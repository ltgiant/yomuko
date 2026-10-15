import json
import threading
from collections.abc import Callable
from pathlib import Path

import psycopg
import pytest
from psycopg.types.json import Jsonb

from yomuko_worker.analysis import service
from yomuko_worker.analysis.lookup import analyze
from yomuko_worker.analysis.service import (
    ANALYZER_VERSION,
    InvalidRequest,
    content_hash,
    get_or_create,
    load,
    to_response,
    validate_request,
)

TEXT = "図書館で本を借りる。"
URL = "https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html"
X1_URL = "https://news.web.nhk/news/easy/x1/x1.html"


def counting_analyze() -> tuple[Callable, list[int]]:
    calls: list[int] = []

    def wrapped(conn: psycopg.Connection, text: str):
        calls.append(1)
        return analyze(conn, text)

    return wrapped, calls


def create(conn: psycopg.Connection, external_id: str = "20990101de00001", text: str = TEXT, **kw):
    return get_or_create(
        conn,
        source="nhk-easy",
        external_id=external_id,
        url=URL,
        text=text,
        content_hash=content_hash(text),
        want_gloss=kw.pop("want_gloss", False),
        **kw,
    )


# 요청 검증 (DB 없음) -------------------------------------------------------------


def test_content_hash_is_prefixed_sha256() -> None:
    assert content_hash("あ") == (
        "sha256:" + "dc5a4d3d82f7e15792959dc661538ae0e541ce66494516f5c9cfd9cd3308494d"
    )


def test_valid_request_returns_the_recomputed_hash() -> None:
    assert validate_request("nhk-easy", "20990101de00001", URL, TEXT, content_hash(TEXT)) == (
        content_hash(TEXT)
    )


@pytest.mark.parametrize(
    ("source", "external_id", "url", "text", "claimed", "code"),
    [
        ("asahi", "x1", X1_URL, TEXT, None, "unknown_source"),
        ("nhk-easy", "bad id!", X1_URL, TEXT, None, "invalid_external_id"),
        ("nhk-easy", "x" * 65, X1_URL, TEXT, None, "invalid_external_id"),
        ("nhk-easy", "x1", "http://news.web.nhk/news/easy/x", TEXT, None, "invalid_url"),
        ("nhk-easy", "x1", "https://evil.example/news/easy/x", TEXT, None, "invalid_url"),
        ("nhk-easy", "x1", "https://news.web.nhk.evil.example/x", TEXT, None, "invalid_url"),
        (
            "nhk-easy",
            "x1",
            "https://evil.example\\@news.web.nhk/news/easy/x1/x1.html",
            TEXT,
            None,
            "invalid_url",
        ),
        (
            "nhk-easy",
            "x1",
            "https://u@news.web.nhk/news/easy/x1/x1.html",
            TEXT,
            None,
            "invalid_url",
        ),
        (
            "nhk-easy",
            "x1",
            "https://news.web.nhk:8443/news/easy/x1/x1.html",
            TEXT,
            None,
            "invalid_url",
        ),
        (
            "nhk-easy",
            "x1",
            "https://news.web.nhk/news/easy/x1/x1\x00.html",
            TEXT,
            None,
            "invalid_url",
        ),
        ("nhk-easy", "x1", "https://news.web.nhk/news/easy/x1/x 1.html", TEXT, None, "invalid_url"),
        (
            "nhk-easy",
            "x1",
            "https://news.web.nhk/news/easy/other/other.html",
            TEXT,
            None,
            "invalid_url",
        ),
        (
            "nhk-easy",
            "x1",
            "https://news.web.nhk/news/easy/x1/" + "a" * 2100 + ".html",
            TEXT,
            None,
            "invalid_url",
        ),
        ("nhk-easy", "x1", X1_URL, "", None, "invalid_text"),
        ("nhk-easy", "x1", X1_URL, "あ" * 20_001, None, "invalid_text"),
        ("nhk-easy", "x1", X1_URL, "あ\ud800い", None, "invalid_text"),
        ("nhk-easy", "x1", X1_URL, TEXT, "sha256:" + "0" * 64, "content_hash_mismatch"),
    ],
)
def test_invalid_requests_are_rejected_with_a_code(
    source: str, external_id: str, url: str, text: str, claimed: str | None, code: str
) -> None:
    claimed_hash = claimed or (content_hash(text) if "\ud800" not in text else "sha256:x")
    with pytest.raises(InvalidRequest) as exc:
        validate_request(source, external_id, url, text, claimed_hash)
    assert exc.value.code == code


# 캐시 (DB) ---------------------------------------------------------------------

pytestmark_db = pytest.mark.integration


@pytestmark_db
def test_same_article_is_analyzed_once(conn: psycopg.Connection) -> None:
    analyze_fn, calls = counting_analyze()

    first = create(conn, analyze_fn=analyze_fn)
    second = create(conn, analyze_fn=analyze_fn)

    assert first.id == second.id and first.id.startswith("an_")
    assert calls == [1]
    assert first.analyzer == ANALYZER_VERSION
    assert first.gloss_status == "pending"
    assert [t["surface"] for t in first.tokens][:2] == ["図書館", "で"]


@pytestmark_db
def test_changed_text_gets_its_own_analysis(conn: psycopg.Connection) -> None:
    first = create(conn)
    second = create(conn, text="図書館で本を読む。")
    assert first.id != second.id


@pytestmark_db
def test_new_analyzer_version_recomputes_and_resets_gloss_when_tokens_change(
    conn: psycopg.Connection,
) -> None:
    analyze_fn, calls = counting_analyze()
    first = create(conn, analyze_fn=analyze_fn)
    # 예전 분석기의 토큰 경계가 달랐던 상황
    conn.execute(
        "UPDATE article_analysis SET analyzer = 'old', tokens = '[]', gloss = '{}',"
        " gloss_status = 'ready' WHERE id = %s",
        (first.id,),
    )

    again = create(conn, analyze_fn=analyze_fn)

    assert (again.id, again.analyzer, again.gloss, again.gloss_status) == (
        first.id,
        ANALYZER_VERSION,
        None,
        "pending",
    )
    assert calls == [1, 1]


@pytestmark_db
def test_gloss_job_is_queued_once_and_only_when_asked(conn: psycopg.Connection) -> None:
    record = create(conn, want_gloss=False)
    jobs = "SELECT count(*) FROM gloss_job WHERE analysis_id = %s"
    assert conn.execute(jobs, (record.id,)).fetchone() == (0,)

    create(conn, want_gloss=True)
    create(conn, want_gloss=True)

    assert conn.execute(jobs, (record.id,)).fetchone() == (1,)


@pytestmark_db
def test_response_uses_current_dictionary_and_gloss_state(conn: psycopg.Connection) -> None:
    conn.execute(
        """INSERT INTO dict_entry (id, headwords, readings, senses, source_ver, en_hash, nf_rank)
           VALUES (8000301, '{図書館}', '{としょかん}', %s, 'test', 'h', 1)""",
        (Jsonb([{"pos": ["n"], "en": ["library"], "ko": []}]),),
    )
    record = create(conn)
    conn.execute(
        """UPDATE dict_entry SET senses = %s, ko_status = 'done' WHERE id = 8000301""",
        (Jsonb([{"pos": ["n"], "en": ["library"], "ko": ["도서관"]}]),),
    )

    body = to_response(conn, load(conn, record.id), want_gloss=False)

    first = body["tokens"][0]
    assert first["surface"] == "図書館" and first["dictIds"] == [8000301]
    assert set(first) == {
        "i",
        "start",
        "end",
        "surface",
        "lemma",
        "reading",
        "pos",
        "dictIds",
        "hanja",
        "parts",
    }
    assert body["dict"]["8000301"]["senses"][0]["ko"] == ["도서관"]  # 분석 뒤 생긴 번역도 보인다
    assert body["sentences"] == [{"s": 0, "start": 0, "end": 10}]
    assert (body["analysisId"], body["gloss"], body["glossStatus"]) == (record.id, None, "disabled")
    assert to_response(conn, record, want_gloss=True)["glossStatus"] == "pending"

    conn.execute(
        "UPDATE article_analysis SET gloss = %s, gloss_status = 'ready' WHERE id = %s",
        (Jsonb({"tokens": []}), record.id),
    )
    ready = load(conn, record.id)
    # 비로그인 요청에는 이미 만든 풀이도 주지 않는다 (LLM 비용, system_design §7)
    hidden = to_response(conn, ready, want_gloss=False)
    assert (hidden["glossStatus"], hidden["gloss"]) == ("disabled", None)
    shown = to_response(conn, ready, want_gloss=True)
    assert (shown["glossStatus"], shown["gloss"]) == ("ready", {"tokens": []})


@pytestmark_db
def test_load_returns_none_for_unknown_ids(conn: psycopg.Connection) -> None:
    assert load(conn, "an_missing") is None


@pytestmark_db
def test_concurrent_requests_analyze_once(db_url: str) -> None:
    analyze_fn, calls = counting_analyze()
    external_id = "test-concurrent"
    barrier = threading.Barrier(2)
    ids: list[str] = []

    def worker() -> None:
        with psycopg.connect(db_url) as own:
            barrier.wait()
            ids.append(create(own, external_id=external_id, analyze_fn=analyze_fn).id)
            own.commit()

    threads = [threading.Thread(target=worker) for _ in range(2)]
    try:
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert calls == [1]
        assert len(set(ids)) == 1
    finally:
        with psycopg.connect(db_url) as cleanup:
            cleanup.execute("DELETE FROM article_analysis WHERE external_id = %s", (external_id,))


def test_analyzer_version_names_the_dictionary_release() -> None:
    assert "sudachidict-core-" in ANALYZER_VERSION
    assert service.ANALYZER_VERSION.endswith("/lookup-v2")


@pytestmark_db
def test_refuses_autocommit_connections(db_url: str) -> None:
    with psycopg.connect(db_url, autocommit=True) as auto, pytest.raises(ValueError):
        create(auto, external_id="test-autocommit")


@pytestmark_db
def test_reanalysis_keeps_gloss_when_tokens_are_unchanged(conn: psycopg.Connection) -> None:
    first = create(conn)
    conn.execute(
        "UPDATE article_analysis SET analyzer = 'old', gloss = %s, gloss_status = 'ready'"
        " WHERE id = %s",
        (Jsonb({"tokens": []}), first.id),
    )

    again = create(conn)

    assert (again.analyzer, again.gloss_status, again.gloss) == (
        ANALYZER_VERSION,
        "ready",
        {"tokens": []},
    )


@pytestmark_db
def test_failed_gloss_is_retried_when_asked_again(conn: psycopg.Connection) -> None:
    record = create(conn)
    conn.execute("UPDATE article_analysis SET gloss_status = 'failed' WHERE id = %s", (record.id,))

    again = create(conn, want_gloss=True)

    assert again.gloss_status == "pending"
    assert conn.execute(
        "SELECT count(*) FROM gloss_job WHERE analysis_id = %s AND status = 'queued'", (record.id,)
    ).fetchone() == (1,)


def fail_gloss(conn: psycopg.Connection, analysis_id: str, error: str, ago: str) -> None:
    """끝난 지 `ago` 지난 실패 잡을 남기고 분석을 failed로 둔다."""
    conn.execute(
        """INSERT INTO gloss_job (analysis_id, status, attempts, last_error, finished_at)
           VALUES (%s, 'failed', 3, %s, now() - %s::interval)""",
        (analysis_id, error, ago),
    )
    conn.execute(
        "UPDATE article_analysis SET gloss_status = 'failed' WHERE id = %s", (analysis_id,)
    )


def queued_jobs(conn: psycopg.Connection, analysis_id: str) -> int:
    return conn.execute(
        "SELECT count(*) FROM gloss_job WHERE analysis_id = %s AND status = 'queued'",
        (analysis_id,),
    ).fetchone()[0]


@pytestmark_db
@pytest.mark.parametrize("error", ["too_large", "max_tokens"])
def test_permanent_gloss_failures_are_not_retried(conn: psycopg.Connection, error: str) -> None:
    record = create(conn)
    fail_gloss(conn, record.id, error, "2 days")

    again = create(conn, want_gloss=True)

    assert again.gloss_status == "failed"
    assert queued_jobs(conn, record.id) == 0


@pytestmark_db
def test_recent_gloss_failures_wait_for_a_cooldown(conn: psycopg.Connection) -> None:
    record = create(conn)
    fail_gloss(conn, record.id, "schema", "10 minutes")

    assert create(conn, want_gloss=True).gloss_status == "failed"
    assert queued_jobs(conn, record.id) == 0

    conn.execute(
        "UPDATE gloss_job SET finished_at = now() - interval '2 hours' WHERE analysis_id = %s",
        (record.id,),
    )
    assert create(conn, want_gloss=True).gloss_status == "pending"
    assert queued_jobs(conn, record.id) == 1


@pytestmark_db
def test_gloss_retries_stop_after_too_many_failed_jobs(conn: psycopg.Connection) -> None:
    record = create(conn)
    for _ in range(service.MAX_FAILED_GLOSS_JOBS):
        fail_gloss(conn, record.id, "schema", "2 days")

    assert create(conn, want_gloss=True).gloss_status == "failed"
    assert queued_jobs(conn, record.id) == 0


@pytestmark_db
def test_reanalysis_with_new_boundaries_clears_the_failure_history(
    conn: psycopg.Connection,
) -> None:
    record = create(conn)
    fail_gloss(conn, record.id, "max_tokens", "10 minutes")
    conn.execute(
        "UPDATE article_analysis SET analyzer = 'old', tokens = '[]' WHERE id = %s", (record.id,)
    )

    again = create(conn, want_gloss=True)

    assert again.gloss_status == "pending"
    assert queued_jobs(conn, record.id) == 1
    assert conn.execute(
        "SELECT count(*) FROM gloss_job WHERE analysis_id = %s AND status = 'failed'",
        (record.id,),
    ).fetchone() == (0,)


@pytestmark_db
def test_reanalysis_drops_gloss_when_sentences_change(conn: psycopg.Connection) -> None:
    first = create(conn)
    conn.execute(
        """UPDATE article_analysis SET analyzer = 'old', sentences = '[]', gloss = %s,
             gloss_status = 'ready' WHERE id = %s""",
        (Jsonb({"tokens": []}), first.id),
    )

    again = create(conn)

    assert (again.gloss_status, again.gloss) == ("pending", None)


@pytestmark_db
def test_response_drops_dictionary_ids_that_no_longer_exist(conn: psycopg.Connection) -> None:
    conn.execute(
        """INSERT INTO dict_entry (id, headwords, readings, senses, source_ver, en_hash, nf_rank)
           VALUES (8000501, '{図書館}', '{としょかん}', %s, 'test', 'h', 1)""",
        (Jsonb([{"pos": ["n"], "en": ["library"], "ko": []}]),),
    )
    record = create(conn)
    conn.execute("DELETE FROM dict_entry WHERE id = 8000501")

    body = to_response(conn, load(conn, record.id), want_gloss=False)

    assert body["tokens"][0]["dictIds"] == []
    assert "8000501" not in body["dict"]


@pytestmark_db
def test_tokenizer_failures_become_invalid_text(conn: psycopg.Connection) -> None:
    def failing(conn: psycopg.Connection, text: str):
        raise ValueError("Sudachi가 분석하지 못하는 텍스트입니다")

    with pytest.raises(InvalidRequest) as exc:
        create(conn, external_id="test-tokenizer-fail", analyze_fn=failing)
    assert exc.value.code == "invalid_text"


ARTICLE_URL_CASES = json.loads(
    (
        Path(__file__).resolve().parents[4] / "packages/contracts/fixtures/article-urls.json"
    ).read_text(encoding="utf-8")
)


@pytest.mark.parametrize(
    "case", ARTICLE_URL_CASES["nhk-easy"]["accept"], ids=lambda case: case["url"][-40:]
)
def test_article_urls_the_extension_sends_are_accepted(case: dict) -> None:
    text = "本文"
    assert validate_request("nhk-easy", case["id"], case["url"], text, content_hash(text))


@pytest.mark.parametrize("url", ARTICLE_URL_CASES["nhk-easy"]["reject"], ids=lambda url: url[-40:])
def test_article_urls_the_extension_refuses_are_rejected(url: str) -> None:
    text = "本文"
    for external_id in ("a", "x"):  # 형식이 맞는 ID여도 URL 규칙 때문에 거부된다
        with pytest.raises(InvalidRequest) as exc:
            validate_request("nhk-easy", external_id, url, text, content_hash(text))
        assert exc.value.code == "invalid_url"
    with pytest.raises(InvalidRequest):
        validate_request("nhk-easy", url.rstrip("/").split("/")[-2], url, text, content_hash(text))
