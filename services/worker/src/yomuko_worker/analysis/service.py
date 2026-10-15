"""기사 분석 서비스 (task 2.3): 요청 검증, 분석 캐시, 응답 본문.

- 검증: 허용한 매체와 그 도메인 URL만 받는다. 본문 해시는 워커가 다시 계산해 클라이언트 값과
  다르면 거부한다(공유 캐시 오염 방지). 짝 없는 서로게이트가 있으면 해시를 만들 수 없어 거부한다.
- 캐시: (source, external_id, content_hash)마다 분석 한 번. 같은 키의 동시 요청은 advisory lock으로
  줄 세운다. 분석기 버전(ANALYZER_VERSION)이 바뀌면 다시 분석하고, 토큰 번호가 달라지므로 LLM
  풀이도 버린다.
- 응답: 토큰·문장은 캐시에서, 사전 뜻은 응답할 때 DB에서 읽는다(나중에 생긴 번역 반영).

호출자가 연 트랜잭션 안에서 실행하고 커밋은 호출자가 한다.
"""

import hashlib
import re
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from importlib.metadata import version
from typing import Any
from urllib.parse import urlsplit

import psycopg
from psycopg.types.json import Jsonb

from yomuko_worker.analysis.lookup import Analysis, TokenLookup, analyze, entry_views
from yomuko_worker.analysis.tokenize import MAX_TEXT_LENGTH, Sentence, Token

# 사전 릴리스나 조인 규칙이 바뀌면 같은 본문도 결과가 달라진다
ANALYZER_VERSION = f"sudachidict-core-{version('sudachidict-core')}/lookup-v1"

# 매체 → 허용 호스트 (확장 어댑터와 맞춘다)
SOURCES: Mapping[str, frozenset[str]] = {"nhk-easy": frozenset({"news.web.nhk"})}

_EXTERNAL_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
_SURROGATE = re.compile("[\ud800-\udfff]")

_SELECT = """
SELECT id, source, external_id, url, content_hash, tokens, sentences, gloss, gloss_status, analyzer
FROM article_analysis
"""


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
    hosts = SOURCES.get(source)
    if hosts is None:
        raise InvalidRequest("unknown_source", "지원하지 않는 매체입니다")
    if not _EXTERNAL_ID.fullmatch(external_id):
        raise InvalidRequest("invalid_external_id", "기사 ID 형식이 올바르지 않습니다")
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.hostname not in hosts:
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
    key = "\x1f".join((source, external_id, content_hash))
    if conn.autocommit:
        raise ValueError("트랜잭션 안에서 호출해야 합니다 (advisory lock이 커밋까지 유지돼야 함)")
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (key,))
    row = conn.execute(
        _SELECT + "WHERE source = %s AND external_id = %s AND content_hash = %s",
        (source, external_id, content_hash),
    ).fetchone()
    if row is None or row[9] != ANALYZER_VERSION:
        analysis = analyze_fn(conn, text)
        tokens = [
            _token_json(t, lk) for t, lk in zip(analysis.tokens, analysis.lookups, strict=True)
        ]
        sentences = [_sentence_json(s) for s in analysis.sentences]
        if row is None:
            row = conn.execute(
                """INSERT INTO article_analysis
                     (id, source, external_id, url, content_hash, tokens, sentences, analyzer)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                   RETURNING id, source, external_id, url, content_hash, tokens, sentences,
                             gloss, gloss_status, analyzer""",
                (
                    f"an_{uuid.uuid4().hex}",
                    source,
                    external_id,
                    url,
                    content_hash,
                    Jsonb(tokens),
                    Jsonb(sentences),
                    ANALYZER_VERSION,
                ),
            ).fetchone()
        else:
            # 토큰 번호가 바뀌므로 이전 풀이는 쓸 수 없다
            row = conn.execute(
                """UPDATE article_analysis
                   SET url = %s, tokens = %s, sentences = %s, analyzer = %s,
                       gloss = NULL, gloss_status = 'pending', gloss_model = NULL
                   WHERE id = %s
                   RETURNING id, source, external_id, url, content_hash, tokens, sentences,
                             gloss, gloss_status, analyzer""",
                (url, Jsonb(tokens), Jsonb(sentences), ANALYZER_VERSION, row[0]),
            ).fetchone()
    record = _record(row)
    if want_gloss and record.gloss_status == "pending":
        conn.execute(
            """INSERT INTO gloss_job (analysis_id) VALUES (%s)
               ON CONFLICT (analysis_id) WHERE status IN ('queued', 'running') DO NOTHING""",
            (record.id,),
        )
    return record


def load(conn: psycopg.Connection, analysis_id: str) -> AnalysisRecord | None:
    row = conn.execute(_SELECT + "WHERE id = %s", (analysis_id,)).fetchone()
    return _record(row) if row else None


def to_response(
    conn: psycopg.Connection, record: AnalysisRecord, want_gloss: bool
) -> dict[str, Any]:
    """docs/system_design.md §3의 응답 본문. 사전 뜻은 지금 DB 상태로 읽는다."""
    views = entry_views(conn, (i for token in record.tokens for i in token["dictIds"]))
    if record.gloss_status in ("ready", "failed"):
        status = record.gloss_status
    else:
        # disabled는 요청자별 상태라 저장하지 않는다 (비로그인 요청에는 풀이를 주지 않음)
        status = "pending" if want_gloss else "disabled"
    return {
        "analysisId": record.id,
        "tokens": record.tokens,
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
