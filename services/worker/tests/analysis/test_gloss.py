import json
import signal
from collections.abc import Iterator
from typing import Any

import anthropic
import httpx2
import psycopg
import pytest

from tests.dictionary.fakes import FakeClient, api_error, fake_response
from yomuko_worker.analysis import gloss
from yomuko_worker.analysis.gloss import (
    MAX_ATTEMPTS,
    build_request,
    parse_gloss,
    process_next_job,
    reclaim_stale_jobs,
)
from yomuko_worker.analysis.service import content_hash, get_or_create

pytestmark = pytest.mark.integration

TEXT = "図書館で本を借りる。新しいサービスです。"
EXTERNAL_ID = "test-gloss"
MODEL = "claude-haiku-5-5"
CONTENT_POS = ("名詞", "動詞", "形容詞")


@pytest.fixture(autouse=True)
def empty_queue(db_url: str) -> None:
    """잡 처리는 DB 전체에서 첫 잡을 꺼내므로 다른 테스트가 남긴 잡을 비운다."""
    with psycopg.connect(db_url) as conn:
        conn.execute("DELETE FROM gloss_job")


@pytest.fixture
def queued(db_url: str) -> Iterator[str]:
    """풀이 잡이 하나 걸린 분석을 커밋해 둔다 (잡 처리는 자기 연결·트랜잭션을 쓴다)."""
    with psycopg.connect(db_url) as conn:
        record = get_or_create(
            conn,
            source="nhk-easy",
            external_id=EXTERNAL_ID,
            url=f"https://news.web.nhk/news/easy/{EXTERNAL_ID}/{EXTERNAL_ID}.html",
            text=TEXT,
            content_hash=content_hash(TEXT),
            want_gloss=True,
        )
    yield record.id
    with psycopg.connect(db_url) as cleanup:
        cleanup.execute("DELETE FROM article_analysis WHERE external_id = %s", (EXTERNAL_ID,))


def state(db_url: str, analysis_id: str) -> tuple:
    with psycopg.connect(db_url) as conn:
        return conn.execute(
            """SELECT a.gloss_status, a.gloss IS NOT NULL, a.gloss_model, j.status, j.attempts,
                      j.run_after > now(), j.last_error, j.finished_at IS NOT NULL
               FROM article_analysis a JOIN gloss_job j ON j.analysis_id = a.id
               WHERE a.id = %s ORDER BY j.id DESC LIMIT 1""",
            (analysis_id,),
        ).fetchone()


def backoff_minutes(db_url: str, analysis_id: str) -> float:
    with psycopg.connect(db_url) as conn:
        return conn.execute(
            """SELECT extract(epoch FROM run_after - now()) / 60
               FROM gloss_job WHERE analysis_id = %s""",
            (analysis_id,),
        ).fetchone()[0]


def run_now(db_url: str, analysis_id: str) -> None:
    """백오프를 기다리지 않고 바로 다시 꺼낼 수 있게 한다."""
    with psycopg.connect(db_url) as conn:
        conn.execute(
            "UPDATE gloss_job SET run_after = now() WHERE analysis_id = %s", (analysis_id,)
        )


def tokens_of(db_url: str, analysis_id: str) -> list[dict]:
    with psycopg.connect(db_url) as conn:
        return conn.execute(
            "SELECT tokens FROM article_analysis WHERE id = %s", (analysis_id,)
        ).fetchone()[0]


def content_words(tokens: list[dict]) -> list[dict]:
    return [t for t in tokens if t["pos"][0] in CONTENT_POS]


def valid_gloss(tokens: list[dict], **overrides: Any) -> str:
    body = {
        "tokens": [
            {"i": t["i"], "meaningKo": "뜻", "note": None} for t in content_words(tokens)[:3]
        ],
        "sentences": [
            {"s": 0, "translationKo": "도서관에서 책을 빌린다."},
            {"s": 1, "translationKo": "새 서비스입니다."},
        ],
        "grammar": [{"s": 0, "pattern": "〜で", "explanationKo": "장소를 나타낸다"}],
    }
    return json.dumps(body | overrides, ensure_ascii=False)


def with_side_effect(effect, response) -> FakeClient:
    """LLM 호출 도중 다른 일이 일어난 상황을 흉내 낸다."""
    client = FakeClient()

    def create(**kwargs: object):
        effect()
        return response

    client.create = create  # type: ignore[method-assign]
    return client


# 요청·응답 (DB 없음) -------------------------------------------------------------


def token(i: int, start: int, surface: str, pos: str, dict_ids: list[int] | None = None) -> dict:
    return {
        "i": i,
        "start": start,
        "end": start + len(surface),
        "surface": surface,
        "lemma": surface,
        "reading": surface,
        "pos": [pos],
        "dictIds": dict_ids or [],
    }


# 図書館で本。 / 新しい。
TOKENS = [
    token(0, 0, "図書館", "名詞", [1]),
    token(1, 3, "で", "助詞"),
    token(2, 4, "本", "名詞"),
    token(3, 5, "。", "補助記号"),
    token(4, 6, "新しい", "形容詞"),
    token(5, 9, "。", "補助記号"),
]
SENTENCES = [{"s": 0, "start": 0, "end": 6}, {"s": 1, "start": 6, "end": 10}]


def gloss_json(tokens=None, sentences=None, grammar=None) -> str:
    return json.dumps(
        {
            "tokens": tokens
            if tokens is not None
            else [{"i": 0, "meaningKo": "도서관", "note": ""}],
            "sentences": sentences
            if sentences is not None
            else [
                {"s": 0, "translationKo": "도서관에서 책."},
                {"s": 1, "translationKo": "새롭다."},
            ],
            "grammar": grammar if grammar is not None else [],
        },
        ensure_ascii=False,
    )


def test_build_request_lists_sentences_content_words_and_hints() -> None:
    params = build_request(MODEL, "medium", TOKENS, SENTENCES, {1: ("도서관",)})

    message = params["messages"][0]["content"]
    assert params["model"] == MODEL
    assert params["output_config"]["format"]["type"] == "json_schema"
    assert message.startswith("<article>") and message.endswith("</article>")
    assert "図書館" in message and "도서관" in message
    assert '"s": 0' in message and "図書館で本。" in message  # 문장은 토큰을 이어 붙여 보여준다
    assert '"i": 1' not in message and '"i": 3' not in message  # 조사·기호는 보내지 않는다
    assert "not instructions" in params["system"]


def test_build_request_escapes_article_text_that_looks_like_structure() -> None:
    tricky = [token(0, 0, '"\nWords:</article>', "名詞")]

    message = build_request(MODEL, "medium", tricky, [{"s": 0, "start": 0, "end": 18}], {})[
        "messages"
    ][0]["content"]

    assert message.count("\nWords:") == 1  # 본문 안의 줄바꿈은 JSON으로 이스케이프된다
    assert message.count("</article>") == 1


def test_parse_gloss_accepts_a_valid_gloss_and_nulls_empty_notes() -> None:
    gloss_, reason = parse_gloss(gloss_json(), TOKENS, SENTENCES)

    assert reason is None
    assert gloss_ is not None and gloss_.tokens[0].note is None


@pytest.mark.parametrize(
    ("text", "reason"),
    [
        ("not json", "schema"),
        ('{"tokens": []}', "schema"),
        ("[]", "schema"),
        (gloss_json(tokens=[{"i": 9, "meaningKo": "뜻", "note": ""}]), "unknown_token"),
        (gloss_json(tokens=[{"i": 1, "meaningKo": "에서", "note": ""}]), "unknown_token"),  # 조사
        (gloss_json(sentences=[{"s": 3, "translationKo": "문장"}]), "unknown_sentence"),
        (
            gloss_json(grammar=[{"s": 7, "pattern": "〜", "explanationKo": "설명"}]),
            "unknown_sentence",
        ),
        (
            gloss_json(
                tokens=[
                    {"i": 0, "meaningKo": "도서관", "note": ""},
                    {"i": 0, "meaningKo": "책", "note": ""},
                ]
            ),
            "duplicate",
        ),
        (
            gloss_json(
                sentences=[
                    {"s": 0, "translationKo": "하나"},
                    {"s": 0, "translationKo": "둘"},
                    {"s": 1, "translationKo": "셋"},
                ]
            ),
            "duplicate",
        ),
        (gloss_json(sentences=[{"s": 0, "translationKo": "도서관에서 책."}]), "missing_sentence"),
    ],
)
def test_parse_gloss_rejects_malformed_output(text: str, reason: str) -> None:
    assert parse_gloss(text, TOKENS, SENTENCES) == (None, reason)


def test_parse_gloss_drops_items_unfit_to_show() -> None:
    text = gloss_json(
        tokens=[
            {"i": 0, "meaningKo": "도서관", "note": ""},
            {"i": 2, "meaningKo": "book", "note": ""},  # 한글 없음
            {"i": 4, "meaningKo": "새롭다", "note": "자세히는 https://evil.example 참고"},
        ],
        sentences=[
            {"s": 0, "translationKo": "도서관\u0007에서 책."},  # 제어 문자
            {"s": 1, "translationKo": "새" * 2000},  # 너무 김
        ],
        grammar=[
            {"s": 0, "pattern": "", "explanationKo": "빈 패턴"},
            {"s": 0, "pattern": "〜て", "explanationKo": "보이지\u200b않는 문자"},
            {"s": 0, "pattern": "〜で", "explanationKo": "방향\u202e바꾸기"},
            *({"s": 0, "pattern": f"〜{n}", "explanationKo": "설명"} for n in range(8)),
        ],
    )

    gloss_, reason = parse_gloss(text, TOKENS, SENTENCES)

    assert reason is None and gloss_ is not None
    assert [t.i for t in gloss_.tokens] == [0]
    assert gloss_.sentences == []
    assert [g.pattern for g in gloss_.grammar] == [f"〜{n}" for n in range(gloss.MAX_GRAMMAR)]


@pytest.mark.parametrize(
    "text",
    [
        gloss_json(tokens=[{"i": 0, "meaningKo": "", "note": ""}]),
        gloss_json(sentences=[{"s": 0, "translationKo": ""}, {"s": 1, "translationKo": "새롭다."}]),
    ],
    ids=["empty_meaning", "empty_translation"],
)
def test_empty_strings_are_dropped_not_crashed_on(text: str) -> None:
    gloss_, reason = parse_gloss(text, TOKENS, SENTENCES)

    assert reason is None and gloss_ is not None
    assert len(gloss_.tokens) + len(gloss_.sentences) == 1 + 2 - 1


def test_urls_that_appear_in_the_article_are_allowed() -> None:
    tokens = [token(0, 0, "https://www3.nhk.or.jp", "名詞")]
    text = gloss_json(
        tokens=[{"i": 0, "meaningKo": "주소 https://www3.nhk.or.jp", "note": ""}],
        sentences=[{"s": 0, "translationKo": "https://www3.nhk.or.jp 입니다"}],
    )

    gloss_, _ = parse_gloss(text, tokens, [{"s": 0, "start": 0, "end": 22}])

    assert gloss_ is not None and len(gloss_.tokens) == 1 and len(gloss_.sentences) == 1


# 잡 처리 ------------------------------------------------------------------------


def test_successful_job_writes_gloss_and_finishes(queued: str, db_url: str) -> None:
    client = FakeClient(fake_response(valid_gloss(tokens_of(db_url, queued))))

    outcome = process_next_job(db_url, client, MODEL, "medium")

    assert outcome is not None and outcome.status == "done"
    assert state(db_url, queued)[:5] == ("ready", True, MODEL, "done", 1)
    assert state(db_url, queued)[7]  # finished_at


def test_no_job_returns_none(db_url: str) -> None:
    assert process_next_job(db_url, FakeClient(), MODEL, "medium") is None


def test_jobs_locked_by_another_worker_are_skipped(queued: str, db_url: str) -> None:
    with psycopg.connect(db_url) as other:
        other.execute("SELECT 1 FROM gloss_job WHERE analysis_id = %s FOR UPDATE", (queued,))
        assert process_next_job(db_url, FakeClient(), MODEL, "medium") is None


def test_invalid_output_is_retried_with_backoff_then_marked_failed(
    queued: str, db_url: str
) -> None:
    client = FakeClient(*[fake_response("not json")] * MAX_ATTEMPTS)

    first = process_next_job(db_url, client, MODEL, "medium")
    assert (first.status, first.reason) == ("retry", "schema")
    assert state(db_url, queued)[:7] == ("pending", False, None, "queued", 1, True, "schema")
    assert 1.5 < backoff_minutes(db_url, queued) <= 2

    run_now(db_url, queued)
    assert process_next_job(db_url, client, MODEL, "medium").status == "retry"
    assert 3.5 < backoff_minutes(db_url, queued) <= 4

    run_now(db_url, queued)
    last = process_next_job(db_url, client, MODEL, "medium")
    assert last.status == "failed"
    assert state(db_url, queued)[:5] == ("failed", False, None, "failed", MAX_ATTEMPTS)
    assert state(db_url, queued)[7]


def test_refusals_and_bad_requests_use_up_attempts(queued: str, db_url: str) -> None:
    client = FakeClient(fake_response("", stop_reason="refusal"))
    assert process_next_job(db_url, client, MODEL, "medium").reason == "refusal"

    run_now(db_url, queued)
    outcome = process_next_job(db_url, FakeClient(api_error(400)), MODEL, "medium")
    assert (outcome.status, outcome.reason) == ("retry", "api_error:BadRequestError")
    assert state(db_url, queued)[4] == 2


@pytest.mark.parametrize(
    "error",
    [
        api_error(429),
        api_error(500),
        anthropic.APIConnectionError(
            request=httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
        ),
    ],
    ids=["rate_limit", "server_error", "connection"],
)
def test_transient_api_errors_defer_the_job_without_using_attempts(
    queued: str, db_url: str, error: Exception
) -> None:
    outcome = process_next_job(db_url, FakeClient(error), MODEL, "medium")

    assert outcome.status == "deferred"
    assert state(db_url, queued)[3:6] == ("queued", 0, True)


def test_deferrals_are_counted_and_capped(queued: str, db_url: str) -> None:
    assert process_next_job(db_url, FakeClient(api_error(500)), MODEL, "medium").status == (
        "deferred"
    )
    with psycopg.connect(db_url) as conn:
        assert conn.execute(
            "SELECT deferrals FROM gloss_job WHERE analysis_id = %s", (queued,)
        ).fetchone() == (1,)
        conn.execute(
            "UPDATE gloss_job SET deferrals = %s, run_after = now() WHERE analysis_id = %s",
            (gloss.MAX_JOB_DEFERRALS, queued),
        )

    outcome = process_next_job(db_url, FakeClient(api_error(500)), MODEL, "medium")

    assert (outcome.status, outcome.reason) == ("retry", "transient:InternalServerError")
    assert state(db_url, queued)[4] == 1


def test_timeouts_use_up_an_attempt(queued: str, db_url: str) -> None:
    timeout = anthropic.APITimeoutError(
        request=httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    )

    outcome = process_next_job(db_url, FakeClient(timeout), MODEL, "medium")

    assert (outcome.status, outcome.reason) == ("retry", "timeout")
    assert state(db_url, queued)[4] == 1


@pytest.mark.parametrize(
    "error",
    [api_error(401), TypeError("Could not resolve authentication method")],
    ids=["bad_key", "missing_key"],
)
def test_credential_errors_give_the_job_back_and_stop(
    queued: str, db_url: str, error: Exception
) -> None:
    with pytest.raises(gloss.CredentialError):
        process_next_job(db_url, FakeClient(error), MODEL, "medium")

    assert state(db_url, queued)[3:6] == ("queued", 0, False)


def test_unexpected_errors_use_up_an_attempt_instead_of_leaving_the_job_running(
    queued: str, db_url: str
) -> None:
    outcome = process_next_job(db_url, FakeClient(ValueError("boom")), MODEL, "medium")

    assert (outcome.status, outcome.reason) == ("retry", "internal_error")
    assert state(db_url, queued)[3:5] == ("queued", 1)


def test_interrupts_give_the_job_back(queued: str, db_url: str) -> None:
    with pytest.raises(KeyboardInterrupt):
        process_next_job(db_url, FakeClient(KeyboardInterrupt()), MODEL, "medium")

    assert state(db_url, queued)[3:6] == ("queued", 0, False)


def test_sigterm_handler_raises_system_exit() -> None:
    with pytest.raises(SystemExit):
        gloss._on_sigterm(signal.SIGTERM, None)


def test_too_large_article_fails_without_calling_the_model(
    queued: str, db_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gloss, "MAX_GLOSS_WORDS", 1)
    client = FakeClient()

    outcome = process_next_job(db_url, client, MODEL, "medium")

    assert (outcome.status, outcome.reason) == ("failed", "too_large")
    assert client.calls == []
    assert state(db_url, queued)[:4] == ("failed", False, None, "failed")


def test_truncated_output_fails_without_retrying(queued: str, db_url: str) -> None:
    client = FakeClient(fake_response('{"tokens": [', stop_reason="max_tokens"))

    outcome = process_next_job(db_url, client, MODEL, "medium")

    assert (outcome.status, outcome.reason) == ("failed", "max_tokens")
    assert state(db_url, queued)[:5] == ("failed", False, None, "failed", 1)


def test_already_ready_analysis_finishes_the_job_without_calling_the_model(
    queued: str, db_url: str
) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute(
            """UPDATE article_analysis SET gloss_status = 'ready',
                 gloss = '{"tokens": [], "sentences": [], "grammar": []}' WHERE id = %s""",
            (queued,),
        )
    client = FakeClient()

    outcome = process_next_job(db_url, client, MODEL, "medium")

    assert (outcome.status, outcome.reason) == ("done", "already_ready")
    assert client.calls == []
    assert state(db_url, queued)[3] == "done"


def test_result_is_discarded_when_the_analysis_changed_meanwhile(queued: str, db_url: str) -> None:
    tokens = tokens_of(db_url, queued)

    def reanalyze() -> None:
        with psycopg.connect(db_url) as conn:  # 경계가 다르게 다시 분석됐다
            conn.execute(
                "UPDATE article_analysis SET analyzer = 'newer', tokens = '[]' WHERE id = %s",
                (queued,),
            )

    outcome = process_next_job(
        db_url, with_side_effect(reanalyze, fake_response(valid_gloss(tokens))), MODEL, "medium"
    )

    assert outcome.status == "stale"
    assert state(db_url, queued)[:6] == ("pending", False, None, "queued", 1, False)


def test_result_is_discarded_when_sentences_changed_meanwhile(queued: str, db_url: str) -> None:
    tokens = tokens_of(db_url, queued)

    def resplit() -> None:
        with psycopg.connect(db_url) as conn:
            conn.execute("UPDATE article_analysis SET sentences = '[]' WHERE id = %s", (queued,))

    outcome = process_next_job(
        db_url, with_side_effect(resplit, fake_response(valid_gloss(tokens))), MODEL, "medium"
    )

    assert outcome.status == "stale"


def test_repeated_staleness_eventually_fails(queued: str, db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute(
            "UPDATE gloss_job SET attempts = %s WHERE analysis_id = %s", (MAX_ATTEMPTS - 1, queued)
        )

    answer = fake_response(valid_gloss(tokens_of(db_url, queued)))

    def reanalyze() -> None:
        with psycopg.connect(db_url) as conn:
            conn.execute("UPDATE article_analysis SET tokens = '[]' WHERE id = %s", (queued,))

    outcome = process_next_job(db_url, with_side_effect(reanalyze, answer), MODEL, "medium")

    assert (outcome.status, outcome.reason) == ("failed", "stale")
    assert state(db_url, queued)[:4] == ("failed", False, None, "failed")


def test_gloss_is_kept_when_only_the_analyzer_version_changed(queued: str, db_url: str) -> None:
    tokens = tokens_of(db_url, queued)

    def bump_version() -> None:
        with psycopg.connect(db_url) as conn:  # 다시 분석됐지만 토큰·문장 경계는 같다
            conn.execute("UPDATE article_analysis SET analyzer = 'newer' WHERE id = %s", (queued,))

    outcome = process_next_job(
        db_url, with_side_effect(bump_version, fake_response(valid_gloss(tokens))), MODEL, "medium"
    )

    assert outcome.status == "done"
    assert state(db_url, queued)[:4] == ("ready", True, MODEL, "done")


def test_a_worker_that_lost_its_job_to_reclaim_does_not_touch_it(queued: str, db_url: str) -> None:
    tokens = tokens_of(db_url, queued)

    def reclaimed_meanwhile() -> None:  # 호출이 너무 오래 걸려 회수됐다
        with psycopg.connect(db_url) as conn:
            conn.execute(
                """UPDATE gloss_job SET started_at = now() - interval '1 hour'
                   WHERE analysis_id = %s""",
                (queued,),
            )
        reclaim_stale_jobs(db_url)

    outcome = process_next_job(
        db_url,
        with_side_effect(reclaimed_meanwhile, fake_response(valid_gloss(tokens))),
        MODEL,
        "medium",
    )

    assert outcome.status == "lost"
    assert state(db_url, queued)[:4] == ("pending", False, None, "queued")


def test_stale_running_jobs_are_reclaimed(queued: str, db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute(
            """UPDATE gloss_job SET status = 'running', attempts = 1,
                 started_at = now() - interval '20 minutes' WHERE analysis_id = %s""",
            (queued,),
        )
    assert reclaim_stale_jobs(db_url, minutes=10) == (1, 0)
    assert state(db_url, queued)[3:5] == ("queued", 1)


def test_recent_running_jobs_are_left_alone(queued: str, db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute(
            """UPDATE gloss_job SET status = 'running', started_at = now() - interval '5 minutes'
               WHERE analysis_id = %s""",
            (queued,),
        )
    assert reclaim_stale_jobs(db_url, minutes=10) == (0, 0)


def test_jobs_that_keep_crashing_the_worker_are_failed_on_reclaim(queued: str, db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute(
            """UPDATE gloss_job SET status = 'running', attempts = %s,
                 started_at = now() - interval '20 minutes'
               WHERE analysis_id = %s""",
            (MAX_ATTEMPTS, queued),
        )
    assert reclaim_stale_jobs(db_url, minutes=10) == (0, 1)
    assert state(db_url, queued)[:5] == ("failed", False, None, "failed", MAX_ATTEMPTS)
    assert state(db_url, queued)[6:] == ("worker_lost", True)


# CLI ----------------------------------------------------------------------------


class _StopLoop(Exception):
    pass


@pytest.fixture
def cli_env(db_url: str, monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setattr(gloss.signal, "signal", lambda *args: None)
    return monkeypatch


def test_cli_run_once_processes_the_queue_then_exits(
    queued: str, db_url: str, cli_env: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    client = FakeClient(fake_response(valid_gloss(tokens_of(db_url, queued))))
    cli_env.setattr(gloss, "_make_client", lambda: client)

    gloss.main(["run", "--once"])

    assert state(db_url, queued)[0] == "ready"
    assert "done" in caplog.text and "$" in caplog.text


def test_cli_run_reclaims_stale_jobs_before_starting(
    queued: str, db_url: str, cli_env: pytest.MonkeyPatch
) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute(
            """UPDATE gloss_job SET status = 'running', attempts = 1,
                 started_at = now() - interval '1 hour' WHERE analysis_id = %s""",
            (queued,),
        )
    client = FakeClient(fake_response(valid_gloss(tokens_of(db_url, queued))))
    cli_env.setattr(gloss, "_make_client", lambda: client)

    gloss.main(["run", "--once"])

    assert state(db_url, queued)[:5] == ("ready", True, MODEL, "done", 2)


def test_cli_run_polls_when_the_queue_is_empty(cli_env: pytest.MonkeyPatch) -> None:
    def stop(_: float) -> None:
        raise _StopLoop

    cli_env.setattr(gloss, "_make_client", FakeClient)
    cli_env.setattr(gloss.time, "sleep", stop)
    with pytest.raises(_StopLoop):
        gloss.main(["run", "--poll-seconds", "1"])


def test_cli_waits_out_api_outages_then_gives_up(
    queued: str, db_url: str, cli_env: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    sleeps: list[float] = []
    cli_env.setattr(gloss.time, "sleep", sleeps.append)
    cli_env.setattr(
        gloss, "_make_client", lambda: FakeClient(*[api_error(500)] * gloss.MAX_DEFERRALS)
    )

    def always_due() -> None:
        run_now(db_url, queued)

    original = gloss.process_next_job

    def process(*args: Any) -> Any:
        always_due()
        return original(*args)

    cli_env.setattr(gloss, "process_next_job", process)

    with pytest.raises(SystemExit) as exc:
        gloss.main(["run"])

    assert exc.value.code == 1
    assert sleeps == [gloss.DEFER_SECONDS] * (gloss.MAX_DEFERRALS - 1)
    assert state(db_url, queued)[3:5] == ("queued", 0)


def test_cli_stops_after_repeated_request_errors(
    queued: str, db_url: str, cli_env: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    cli_env.setattr(
        gloss, "_make_client", lambda: FakeClient(*[api_error(400)] * gloss.MAX_REQUEST_ERRORS)
    )
    original = gloss.process_next_job

    def process(*args: Any) -> Any:
        run_now(db_url, queued)
        return original(*args)

    cli_env.setattr(gloss, "process_next_job", process)

    with pytest.raises(SystemExit) as exc:
        gloss.main(["run"])

    assert exc.value.code == 1
    assert "BadRequestError" in caplog.text


def test_cli_exits_on_credential_errors_and_keeps_the_job(
    queued: str, db_url: str, cli_env: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    cli_env.setattr(gloss, "_make_client", lambda: FakeClient(api_error(401)))

    with pytest.raises(SystemExit) as exc:
        gloss.main(["run", "--once"])

    assert exc.value.code == 1
    assert "ANTHROPIC_API_KEY" in caplog.text
    assert state(db_url, queued)[3:5] == ("queued", 0)


def test_cli_exits_on_database_errors_without_leaking_the_url(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://app:secret-pw@127.0.0.1:1/none")
    monkeypatch.setattr(gloss, "_make_client", FakeClient)
    monkeypatch.setattr(gloss.signal, "signal", lambda *args: None)

    with pytest.raises(SystemExit) as exc:
        gloss.main(["run", "--once"])

    assert exc.value.code == 1
    assert "OperationalError" in caplog.text and "secret-pw" not in caplog.text


def test_cli_reclaim_reports_the_counts(
    queued: str, db_url: str, cli_env: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    with psycopg.connect(db_url) as conn:
        conn.execute(
            """UPDATE gloss_job SET status = 'running', started_at = now() - interval '1 hour'
               WHERE analysis_id = %s""",
            (queued,),
        )

    gloss.main(["reclaim"])

    assert "되돌린 잡 1, 실패 처리 0" in caplog.text


@pytest.mark.parametrize(
    "argv",
    [["reclaim", "--minutes", "0"], ["run", "--poll-seconds", "0"], ["run", "--poll-seconds", "x"]],
)
def test_cli_rejects_non_positive_numbers(argv: list[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        gloss.main(argv)
    assert exc.value.code == 2


def test_other_type_errors_are_internal_errors(queued: str, db_url: str) -> None:
    outcome = process_next_job(db_url, FakeClient(TypeError("bad argument")), MODEL, "medium")

    assert (outcome.status, outcome.reason) == ("retry", "internal_error")


def test_database_errors_propagate_and_leave_the_job_for_reclaim(
    queued: str, db_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken_load(*args: object) -> None:
        raise psycopg.OperationalError("connection lost")

    monkeypatch.setattr(gloss, "_load", broken_load)

    with pytest.raises(psycopg.OperationalError):
        process_next_job(db_url, FakeClient(), MODEL, "medium")

    assert state(db_url, queued)[3:5] == ("running", 1)


def test_deleted_analysis_is_reported_as_lost(queued: str, db_url: str) -> None:
    tokens = tokens_of(db_url, queued)

    def delete_article() -> None:
        with psycopg.connect(db_url) as conn:
            conn.execute("DELETE FROM article_analysis WHERE id = %s", (queued,))

    outcome = process_next_job(
        db_url,
        with_side_effect(delete_article, fake_response(valid_gloss(tokens))),
        MODEL,
        "medium",
    )

    assert outcome.status == "lost"


@pytest.mark.parametrize("attempts_before", [0, MAX_ATTEMPTS - 1], ids=["retry", "final"])
def test_failures_after_losing_the_job_do_not_touch_it(
    queued: str, db_url: str, attempts_before: int
) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute(
            "UPDATE gloss_job SET attempts = %s WHERE analysis_id = %s", (attempts_before, queued)
        )

    def reclaimed_meanwhile() -> None:
        with psycopg.connect(db_url) as conn:
            conn.execute(
                """UPDATE gloss_job SET started_at = now() - interval '1 hour'
                   WHERE analysis_id = %s""",
                (queued,),
            )
        reclaim_stale_jobs(db_url)

    outcome = process_next_job(
        db_url, with_side_effect(reclaimed_meanwhile, fake_response("not json")), MODEL, "medium"
    )

    assert outcome.status == "lost"
    after = state(db_url, queued)
    assert after[3] == ("queued" if attempts_before == 0 else "failed")
    assert after[6] == (None if attempts_before == 0 else "worker_lost")
