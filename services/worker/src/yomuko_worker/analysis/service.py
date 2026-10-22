"""기사 분석 서비스 (task 2.3): 요청 검증, 분석 캐시, 응답 본문.

- 검증: 허용한 매체의 기사 URL 형식만 받는다(매체별 정규식, 브라우저와 해석이 갈리는 \\·userinfo·
  포트·공백·제어 문자는 형식에서 걸러진다). 본문 해시는 워커가 다시 계산해 클라이언트 값과 다르면
  거부한다(공유 캐시 오염 방지). 짝 없는 서로게이트가 있으면 해시를 만들 수 없어 거부한다.
- 캐시: (source, external_id, content_hash)마다 분석 한 번. 캐시 적중은 잠금 없이 읽고, 없거나
  분석기 버전(ANALYZER_VERSION)이 다를 때만 advisory lock을 잡고 다시 확인한 뒤 분석한다. 다시
  분석해도 토큰·문장 경계가 같으면 LLM 풀이를 유지한다(풀이는 토큰·문장 번호에 묶여 있다).
- 풀이 잡: 분석당 대기·실행 중인 잡은 하나다. 실패한 풀이는 다시 요청되면 큐에 넣되, 다시 해도
  같을 실패(PERMANENT_GLOSS_ERRORS)는 넣지 않고, 그 밖의 실패는 쿨다운과 실패 잡 수 상한을 둔다
  (LLM 비용이 요청마다 반복되지 않도록).
- 응답: 토큰·문장은 캐시에서, 사전 뜻은 응답할 때 DB에서 읽는다(나중에 생긴 번역 반영). 비로그인
  요청(want_gloss=False)에는 이미 만든 풀이도 주지 않는다.

호출자가 연 트랜잭션 안에서 실행하고 커밋은 호출자가 한다.
"""

import hashlib
import re
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from importlib.metadata import version
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from yomuko_worker.analysis.lookup import Analysis, TokenLookup, analyze, entry_views
from yomuko_worker.analysis.tokenize import MAX_TEXT_LENGTH, Sentence, Token

# 사전 릴리스나 조인 규칙이 바뀌면 같은 본문도 결과가 달라진다
ANALYZER_VERSION = f"sudachidict-core-{version('sudachidict-core')}/lookup-v2"

MAX_URL_LENGTH = 2048

# 같은 토큰으로 다시 해도 같은 결과가 나는 풀이 실패 (gloss.py)
PERMANENT_GLOSS_ERRORS = ("too_large", "max_tokens")
GLOSS_RETRY_COOLDOWN_MINUTES = 60
MAX_FAILED_GLOSS_JOBS = 3

# 매체 → 기사 URL 형식. id 그룹은 externalId와 같아야 한다. 확장은 사이트 어댑터를 두지 않으므로
# (ADR-10) 지금은 이 API를 부르는 클라이언트가 없다. Phase 4에서 문단 단위로 다시 설계한다
_ARTICLE_URLS: Mapping[str, re.Pattern[str]] = {
    "nhk-easy": re.compile(
        # 기사는 폴더 이름과 파일 이름이 같다. 특집 페이지(article/disaster_*.html)는 받지 않는다
        r"https://news\.web\.nhk/news/easy/(?P<id>[A-Za-z0-9_-]{1,64})/(?P=id)\.html"
    ),
}
SOURCES = frozenset(_ARTICLE_URLS)

_EXTERNAL_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
_SURROGATE = re.compile("[\ud800-\udfff]")

_COLUMNS = (
    "id, source, external_id, url, content_hash, tokens, sentences, gloss, gloss_status, analyzer"
)
_SELECT = f"SELECT {_COLUMNS} FROM article_analysis "
_BY_KEY = "WHERE source = %s AND external_id = %s AND content_hash = %s"


class InvalidRequest(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class AnalysisRecord:
    id: str
    source: str
    external_id: str
    url: str
    content_hash: str
    tokens: list[dict[str, Any]]
    sentences: list[dict[str, Any]]
    gloss: dict[str, Any] | None
    gloss_status: str
    analyzer: str


def content_hash(text: str) -> str:
    return "sha256:" + hashlib.sha256(text.encode("utf-8")).hexdigest()


def validate_request(source: str, external_id: str, url: str, text: str, claimed_hash: str) -> str:
    """요청을 검사하고 워커가 계산한 본문 해시를 돌려준다."""
    pattern = _ARTICLE_URLS.get(source)
    if pattern is None:
        raise InvalidRequest("unknown_source", "지원하지 않는 매체입니다")
    if not _EXTERNAL_ID.fullmatch(external_id):
        raise InvalidRequest("invalid_external_id", "기사 ID 형식이 올바르지 않습니다")
    match = pattern.fullmatch(url) if len(url) <= MAX_URL_LENGTH else None
    if match is None or match["id"] != external_id:
        raise InvalidRequest("invalid_url", "허용하지 않는 기사 주소입니다")
    if not 1 <= len(text) <= MAX_TEXT_LENGTH or _SURROGATE.search(text):
        raise InvalidRequest("invalid_text", "본문이 비었거나 너무 길거나 깨졌습니다")
    computed = content_hash(text)
    if claimed_hash != computed:
        raise InvalidRequest("content_hash_mismatch", "본문 해시가 맞지 않습니다")
    return computed


def get_or_create(
    conn: psycopg.Connection,
    *,
    source: str,
    external_id: str,
    url: str,
    text: str,
    content_hash: str,
    want_gloss: bool,
    analyze_fn: Callable[[psycopg.Connection, str], Analysis] = analyze,
) -> AnalysisRecord:
    """검증을 마친 요청의 분석을 캐시에서 찾거나 새로 만든다."""
    if conn.autocommit:
        raise ValueError("트랜잭션 안에서 호출해야 합니다 (advisory lock이 커밋까지 유지돼야 함)")
    key = (source, external_id, content_hash)
    row = conn.execute(_SELECT + _BY_KEY, key).fetchone()
    if row is None or row[9] != ANALYZER_VERSION:
        # 없거나 낡았을 때만 잠그고 다시 확인한다. 같은 키의 동시 요청은 여기서 줄을 선다
        conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", ("\x1f".join(key),))
        row = conn.execute(_SELECT + _BY_KEY, key).fetchone()
        if row is None or row[9] != ANALYZER_VERSION:
            row = _store_analysis(conn, row, key, url, _analyze(analyze_fn, conn, text))
    record = _record(row)
    if want_gloss and record.gloss_status in ("pending", "failed"):
        record = _queue_gloss(conn, record)
    return record


def load(conn: psycopg.Connection, analysis_id: str) -> AnalysisRecord | None:
    row = conn.execute(_SELECT + "WHERE id = %s", (analysis_id,)).fetchone()
    return _record(row) if row else None


def to_response(
    conn: psycopg.Connection, record: AnalysisRecord, want_gloss: bool
) -> dict[str, Any]:
    """docs/system_design.md §3의 응답 본문. 사전 뜻은 지금 DB 상태로 읽는다."""
    views = entry_views(conn, (i for token in record.tokens for i in token["dictIds"]))
    # disabled는 요청자별 상태라 저장하지 않는다. 비로그인 요청에는 이미 만든 풀이도 주지 않는다
    status = record.gloss_status if want_gloss else "disabled"
    tokens = [
        token | {"dictIds": [i for i in token["dictIds"] if i in views]}  # 사라진 항목은 뺀다
        for token in record.tokens
    ]
    return {
        "analysisId": record.id,
        "tokens": tokens,
        "sentences": record.sentences,
        "dict": {
            str(view.id): {
                "headwords": list(view.headwords),
                "readings": list(view.readings),
                "senses": [
                    {"pos": list(s.pos), "en": list(s.en), "ko": list(s.ko)} for s in view.senses
                ],
            }
            for view in views.values()
        },
        "gloss": record.gloss if status == "ready" else None,
        "glossStatus": status,
    }


def _analyze(
    analyze_fn: Callable[[psycopg.Connection, str], Analysis], conn: psycopg.Connection, text: str
) -> Analysis:
    try:
        return analyze_fn(conn, text)
    except ValueError as exc:  # 분석기가 받지 못하는 본문 (tokenize의 ValueError)
        raise InvalidRequest("invalid_text", "분석할 수 없는 본문입니다") from exc


def _store_analysis(
    conn: psycopg.Connection,
    old: Sequence[Any] | None,
    key: tuple[str, str, str],
    url: str,
    analysis: Analysis,
) -> Sequence[Any]:
    tokens = [_token_json(t, lk) for t, lk in zip(analysis.tokens, analysis.lookups, strict=True)]
    sentences = [_sentence_json(s) for s in analysis.sentences]
    if old is None:
        return conn.execute(
            f"""INSERT INTO article_analysis
                  (id, source, external_id, url, content_hash, tokens, sentences, analyzer)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING {_COLUMNS}""",
            (
                f"an_{uuid.uuid4().hex}",
                *key[:2],
                url,
                key[2],
                Jsonb(tokens),
                Jsonb(sentences),
                ANALYZER_VERSION,
            ),
        ).fetchone()
    if gloss_anchors(old[5], old[6]) == gloss_anchors(tokens, sentences):
        # 토큰·문장 경계가 같으면 풀이(토큰·문장 번호 기준)를 그대로 쓸 수 있다
        return conn.execute(
            f"""UPDATE article_analysis SET url = %s, tokens = %s, sentences = %s, analyzer = %s
                WHERE id = %s RETURNING {_COLUMNS}""",
            (url, Jsonb(tokens), Jsonb(sentences), ANALYZER_VERSION, old[0]),
        ).fetchone()
    row = conn.execute(
        f"""UPDATE article_analysis
            SET url = %s, tokens = %s, sentences = %s, analyzer = %s,
                gloss = NULL, gloss_status = 'pending', gloss_model = NULL
            WHERE id = %s RETURNING {_COLUMNS}""",
        (url, Jsonb(tokens), Jsonb(sentences), ANALYZER_VERSION, old[0]),
    ).fetchone()
    # 지난 실패는 예전 토큰 기준이라 재큐잉 정책에서 세지 않도록 지운다 (잠금 순서: 분석 → 잡)
    conn.execute("DELETE FROM gloss_job WHERE analysis_id = %s AND status = 'failed'", (old[0],))
    return row


def gloss_anchors(
    tokens: Sequence[Mapping[str, Any]], sentences: Sequence[Mapping[str, Any]]
) -> tuple[list[tuple[Any, ...]], list[tuple[Any, ...]]]:
    """LLM 풀이가 가리키는 토큰·문장 경계. 같으면 풀이를 그대로 쓸 수 있다."""
    return (
        [(t["i"], t["start"], t["end"], t["surface"]) for t in tokens],
        [(s["s"], s["start"], s["end"]) for s in sentences],
    )


_QUEUE_JOB = """INSERT INTO gloss_job (analysis_id) VALUES (%s)
                 ON CONFLICT (analysis_id) WHERE status IN ('queued', 'running') DO NOTHING"""

# 실패한 풀이를 다시 큐에 넣어도 되는지: 영구 실패가 없고, 최근 실패가 없고, 실패 잡이 상한 미만
_RETRY_BLOCKED = """
SELECT count(*) >= %(max_failed)s
       OR bool_or(last_error = ANY(%(permanent)s))
       OR bool_or(finished_at > now() - make_interval(mins => %(cooldown)s))
FROM gloss_job WHERE analysis_id = %(id)s AND status = 'failed'
"""


def _queue_gloss(conn: psycopg.Connection, record: AnalysisRecord) -> AnalysisRecord:
    """풀이 잡을 분석당 하나만 큐에 넣는다. 실패한 풀이는 재시도 정책을 지킬 때만 다시 넣는다."""
    if record.gloss_status != "failed":
        conn.execute(_QUEUE_JOB, (record.id,))
        return record
    blocked = conn.execute(
        _RETRY_BLOCKED,
        {
            "id": record.id,
            "max_failed": MAX_FAILED_GLOSS_JOBS,
            "permanent": list(PERMANENT_GLOSS_ERRORS),
            "cooldown": GLOSS_RETRY_COOLDOWN_MINUTES,
        },
    ).fetchone()[0]
    if blocked:
        return record
    # 잠금 순서는 분석 → 잡 (gloss.py와 같다). 이미 활성 잡이 있어도 pending이 맞는 상태다
    conn.execute("UPDATE article_analysis SET gloss_status = 'pending' WHERE id = %s", (record.id,))
    conn.execute(_QUEUE_JOB, (record.id,))
    return AnalysisRecord(**(record.__dict__ | {"gloss_status": "pending"}))


def _record(row: Sequence[Any]) -> AnalysisRecord:
    return AnalysisRecord(*row)


def _token_json(token: Token, found: TokenLookup) -> dict[str, Any]:
    return {
        "i": token.i,
        "start": token.start,
        "end": token.end,
        "surface": token.surface,
        "lemma": token.lemma,
        "reading": token.reading,
        "pos": list(token.pos),
        "dictIds": list(found.dict_ids),
        "hanja": [{"char": char, "ko": list(ko)} for char, ko in found.hanja],
        "parts": [
            {
                "start": part.start,
                "end": part.end,
                "surface": part.surface,
                "lemma": part.lemma,
                "reading": part.reading,
            }
            for part in token.parts
        ],
    }


def _sentence_json(sentence: Sentence) -> dict[str, int]:
    return {"s": sentence.s, "start": sentence.start, "end": sentence.end}
