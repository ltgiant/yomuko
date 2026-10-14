import json
import logging
from pathlib import Path

import psycopg
import pytest

from tests.dictionary.fakes import FakeBatchClient, echo_answer, fake_response
from yomuko_worker.dictionary.jmdict import read_jmdict
from yomuko_worker.dictionary.jmdict_ko import (
    collect_batches,
    merge_senses,
    submit_batch,
)
from yomuko_worker.dictionary.load import upsert_entries
from yomuko_worker.dictionary.translate import SenseDecision, Translation

FIXTURE = Path(__file__).parent / "fixtures" / "jmdict_sample.xml"


# 순수 함수 --------------------------------------------------------------------


def test_merge_senses_writes_korean_or_hide_reason_per_sense() -> None:
    senses = [
        {"pos": ["n"], "en": ["love"], "ko": []},
        {"pos": ["n"], "en": ["Ireland"], "misc": ["abbr"], "ko": ["낡은 값"], "hidden": "x"},
    ]
    translation = Translation(
        1, (SenseDecision(ko=("사랑",)), SenseDecision(hidden="abbreviation"))
    )

    merged = merge_senses(senses, translation)

    assert merged == [
        {"pos": ["n"], "en": ["love"], "ko": ["사랑"]},
        {"pos": ["n"], "en": ["Ireland"], "misc": ["abbr"], "ko": [], "hidden": "abbreviation"},
    ]
    assert senses[0]["ko"] == []  # 입력은 바꾸지 않는다


def test_merge_senses_rejects_mismatched_sense_counts() -> None:
    with pytest.raises(ValueError):
        merge_senses([{"en": ["a"], "ko": []}], Translation(1, ()))


# 제출 · 수거 (DB 통합) ------------------------------------------------------------

pytestmark_db = pytest.mark.integration


@pytest.fixture
def loaded(conn: psycopg.Connection) -> psycopg.Connection:
    """샘플 사전을 넣고 다른 항목은 번역 대상에서 빼서, 테스트가 샘플 5개만 다루게 한다."""
    conn.execute("UPDATE dict_entry SET ko_status = 'done' WHERE ko_status = 'pending'")
    with read_jmdict(FIXTURE) as (_, entries):
        upsert_entries(conn, entries, source_ver="2099-01-01")
    return conn


def statuses(conn: psycopg.Connection) -> dict[int, str]:
    rows = conn.execute(
        "SELECT id, ko_status FROM dict_entry WHERE id BETWEEN 9000001 AND 9000005"
    ).fetchall()
    return dict(rows)


def senses_of(conn: psycopg.Connection, entry_id: int) -> list[dict]:
    return conn.execute("SELECT senses FROM dict_entry WHERE id = %s", (entry_id,)).fetchone()[0]


def echo(custom_id: str, items: list[dict]):
    return "succeeded", echo_answer(items)


@pytestmark_db
def test_submit_queues_entries_and_records_the_batch(loaded: psycopg.Connection) -> None:
    client = FakeBatchClient(echo)

    stats = submit_batch(loaded, client, "claude-haiku-5-5", "medium", batch_size=2)

    assert (stats.provider_batch_id, stats.requests, stats.entries) == ("msgbatch_1", 3, 5)
    assert set(statuses(loaded).values()) == {"queued"}
    (requests,) = client.created
    assert [r["custom_id"] for r in requests] == ["r000000", "r000001", "r000002"]
    assert requests[0]["params"]["model"] == "claude-haiku-5-5"
    row = loaded.execute(
        "SELECT model, effort, request_count, entry_count, status, requests"
        " FROM dict_translation_batch WHERE provider_batch_id = 'msgbatch_1'"
    ).fetchone()
    assert row[:5] == ("claude-haiku-5-5", "medium", 3, 5, "submitted")
    assert sum(len(ids) for ids in row[5].values()) == 5


@pytestmark_db
def test_submit_respects_limit_and_skips_when_nothing_is_pending(
    loaded: psycopg.Connection,
) -> None:
    client = FakeBatchClient(echo)

    first = submit_batch(loaded, client, "claude-haiku-5-5", "medium", limit=2)
    assert first.entries == 2
    submit_batch(loaded, client, "claude-haiku-5-5", "medium")
    nothing = submit_batch(loaded, client, "claude-haiku-5-5", "medium")

    assert nothing.provider_batch_id is None
    assert len(client.created) == 2


@pytestmark_db
def test_collect_waits_until_the_batch_has_ended(loaded: psycopg.Connection) -> None:
    client = FakeBatchClient(echo)
    submit_batch(loaded, client, "claude-haiku-5-5", "medium")

    (stats,) = collect_batches(loaded, client)

    assert stats.ended is False
    assert set(statuses(loaded).values()) == {"queued"}


@pytestmark_db
def test_collect_writes_senses_marks_done_and_records_cost(loaded: psycopg.Connection) -> None:
    client = FakeBatchClient(echo)
    submit_batch(loaded, client, "claude-haiku-5-5", "medium", batch_size=2)
    client.status = "ended"

    (stats,) = collect_batches(loaded, client)

    assert (stats.ended, stats.translated, stats.failed, stats.stale) == (True, 5, 0, 0)
    assert set(statuses(loaded).values()) == {"done"}
    assert senses_of(loaded, 9000001)[0]["ko"] == ["뜻"]
    row = loaded.execute(
        "SELECT status, translated, failed, input_tokens, output_tokens, cost_usd"
        " FROM dict_translation_batch WHERE provider_batch_id = 'msgbatch_1'"
    ).fetchone()
    # 요청 3번, 각 입력 1000·출력 100 토큰, Haiku 정가의 50%(배치 할인)
    assert row[:5] == ("collected", 5, 0, 3000, 300)
    assert float(row[5]) == pytest.approx((3000 * 0.10 + 300 * 0.50) / 1_000_000 * 0.5, abs=1e-4)
    assert collect_batches(loaded, client) == []  # 이미 수거한 배치는 다시 보지 않는다


@pytestmark_db
def test_collect_returns_failures_to_pending(loaded: psycopg.Connection) -> None:
    def responder(custom_id: str, items: list[dict]):
        if custom_id == "r000000":
            return "errored", None
        if custom_id == "r000001":
            return "succeeded", fake_response('{"entries": [', stop_reason="max_tokens")
        return "succeeded", echo_answer(items)

    client = FakeBatchClient(responder)
    submit_batch(loaded, client, "claude-haiku-5-5", "medium", batch_size=2)
    client.status = "ended"

    (stats,) = collect_batches(loaded, client)

    assert (stats.translated, stats.failed) == (1, 4)
    assert stats.failure_reasons == {"errored": 2, "max_tokens": 2}
    assert sorted(statuses(loaded).values()) == ["done"] + ["pending"] * 4


@pytestmark_db
def test_collect_skips_entries_whose_english_changed_after_submission(
    loaded: psycopg.Connection,
) -> None:
    client = FakeBatchClient(echo)
    submit_batch(loaded, client, "claude-haiku-5-5", "medium")
    loaded.execute("UPDATE dict_entry SET en_hash = 'changed' WHERE id = 9000001")
    client.status = "ended"

    (stats,) = collect_batches(loaded, client)

    assert (stats.translated, stats.stale) == (4, 1)
    assert senses_of(loaded, 9000001)[0]["ko"] == []


@pytestmark_db
def test_rule_only_entries_are_finished_without_the_api(loaded: psycopg.Connection) -> None:
    loaded.execute(
        """UPDATE dict_entry SET senses = (
             SELECT jsonb_agg(v || '{"misc": ["arch"]}'::jsonb) FROM jsonb_array_elements(senses) v)
           WHERE id = 9000003"""
    )
    client = FakeBatchClient(echo)

    stats = submit_batch(loaded, client, "claude-haiku-5-5", "medium")

    assert (stats.entries, stats.rule_only) == (5, 1)  # 규칙만으로 끝난 항목도 처리 수에 포함
    assert statuses(loaded)[9000003] == "done"
    assert senses_of(loaded, 9000003)[0]["hidden"] == "rule:arch"
    assert "9000003" not in json.dumps(client.created)


# 사전 점검 훅 · CLI ---------------------------------------------------------------


@pytestmark_db
def test_submit_runs_preflight_on_one_entry_before_creating_the_batch(
    loaded: psycopg.Connection,
) -> None:
    client = FakeBatchClient(echo)
    checked: list[int] = []

    def preflight(entry):
        checked.append(entry.id)
        assert client.created == []  # 배치를 만들기 전에 불린다

    submit_batch(loaded, client, "claude-haiku-5-5", "medium", preflight=preflight)

    assert len(checked) == 1


@pytest.fixture
def committed_sample(db_url: str, monkeypatch: pytest.MonkeyPatch):
    """CLI는 자기 연결을 쓰므로 샘플 사전을 커밋해 두고 끝나면 지운다."""
    ids = [9000001, 9000002, 9000003, 9000004, 9000005]
    with psycopg.connect(db_url) as setup, read_jmdict(FIXTURE) as (_, entries):
        upsert_entries(setup, entries, source_ver="2099-01-01")
    monkeypatch.setenv("DATABASE_URL", db_url)
    yield db_url
    with psycopg.connect(db_url) as cleanup:
        cleanup.execute("DELETE FROM dict_entry WHERE id = ANY(%s)", (ids,))
        cleanup.execute("DELETE FROM dict_source_load WHERE version = '2099-01-01'")
        cleanup.execute(
            "DELETE FROM dict_translation_batch WHERE provider_batch_id LIKE 'msgbatch_%'"
        )


@pytestmark_db
def test_cli_submit_status_and_collect_round_trip(
    committed_sample: str, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    from yomuko_worker.dictionary import cli

    caplog.set_level(logging.INFO)
    client = FakeBatchClient(echo)
    monkeypatch.setattr(cli, "_make_client", lambda: client)

    cli.main(["ko-submit", "--batch-size", "2"])
    cli.main(["ko-status"])
    assert "msgbatch_1" in caplog.text and "in_progress" in caplog.text
    client.status = "ended"
    cli.main(["ko-collect", "--wait"])

    with psycopg.connect(committed_sample) as check:
        done = check.execute(
            "SELECT count(*) FROM dict_entry WHERE id BETWEEN 9000001 AND 9000005"
            " AND ko_status = 'done'"
        ).fetchone()
    assert done == (5,)
    assert "번역 5" in caplog.text


@pytestmark_db
def test_cli_submit_stops_when_preflight_fails(
    committed_sample: str, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    from tests.dictionary.fakes import api_error
    from yomuko_worker.dictionary import cli

    def failing(custom_id: str, items: list[dict]):
        raise api_error(400)

    client = FakeBatchClient(failing)
    monkeypatch.setattr(cli, "_make_client", lambda: client)

    with pytest.raises(SystemExit):
        cli.main(["ko-submit"])

    assert client.created == []
    assert "BadRequestError 400" in caplog.text
    with psycopg.connect(committed_sample) as check:
        queued = check.execute(
            "SELECT count(*) FROM dict_entry WHERE ko_status = 'queued'"
        ).fetchone()
    assert queued == (0,)


class FlakyResults(FakeBatchClient):
    """결과를 읽다가 처음 몇 번은 연결이 끊긴다."""

    def __init__(self, responder, failures: int) -> None:
        super().__init__(responder)
        self.failures_left = failures

    def results(self, batch_id: str):
        if self.failures_left > 0:
            self.failures_left -= 1
            import anthropic
            import httpx2

            request = httpx2.Request(
                "GET", "https://api.anthropic.com/v1/messages/batches/x/results"
            )
            raise anthropic.APIConnectionError(request=request)
        yield from super().results(batch_id)


@pytestmark_db
def test_cli_collect_without_wait_reports_network_errors_cleanly(
    committed_sample: str, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    from yomuko_worker.dictionary import cli

    client = FlakyResults(echo, failures=1)
    monkeypatch.setattr(cli, "_make_client", lambda: client)
    cli.main(["ko-submit"])
    client.status = "ended"

    with pytest.raises(SystemExit):
        cli.main(["ko-collect"])

    assert "APIConnectionError" in caplog.text
    with psycopg.connect(committed_sample) as check:
        queued = check.execute(
            "SELECT count(*) FROM dict_entry WHERE id BETWEEN 9000001 AND 9000005"
            " AND ko_status = 'queued'"
        ).fetchone()
    assert queued == (5,)  # 아무것도 쓰지 않고 롤백


@pytestmark_db
def test_cli_collect_with_wait_retries_after_network_errors(
    committed_sample: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from yomuko_worker.dictionary import cli

    client = FlakyResults(echo, failures=2)
    sleeps: list[int] = []
    monkeypatch.setattr(cli, "_make_client", lambda: client)
    monkeypatch.setattr(cli, "_sleep", sleeps.append)
    cli.main(["ko-submit"])
    client.status = "ended"

    cli.main(["ko-collect", "--wait", "--poll-seconds", "7"])

    assert sleeps == [7, 7]
    with psycopg.connect(committed_sample) as check:
        done = check.execute(
            "SELECT count(*) FROM dict_entry WHERE id BETWEEN 9000001 AND 9000005"
            " AND ko_status = 'done'"
        ).fetchone()
    assert done == (5,)


def test_client_uses_short_timeouts_and_retries() -> None:
    from yomuko_worker.dictionary import cli

    client = cli._make_client(api_key="test-key")
    assert client.max_retries == 5
    assert client.timeout.connect == 15.0
    assert client.timeout.read == 300.0
