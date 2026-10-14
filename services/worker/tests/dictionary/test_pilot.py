import json
from pathlib import Path

import psycopg
import pytest

from tests.dictionary.fakes import EchoClient, RaisingClient, api_error
from yomuko_worker.dictionary import cli
from yomuko_worker.dictionary.jmdict import read_jmdict
from yomuko_worker.dictionary.load import upsert_entries
from yomuko_worker.dictionary.pilot import (
    load_pilot_result,
    open_pilot_writer,
    select_pilot_entries,
    write_pilot_summary,
    write_review_page,
)
from yomuko_worker.dictionary.translate import (
    PROMPT_SHA256,
    BatchOutcome,
    PilotEntry,
    PilotResult,
    SenseDecision,
    Translation,
    Usage,
)

FIXTURE = Path(__file__).parent / "fixtures" / "jmdict_sample.xml"
FIXTURE_IDS = [9000001, 9000002, 9000003, 9000004, 9000005]

CHIKU = PilotEntry(1, ("地区",), ("ちく",), ({"pos": ["n"], "en": ["district"], "ko": []},))
SCRIPT = PilotEntry(2, ("<script>",), ("x",), ({"pos": ["n"], "en": ["a & b"], "ko": []},))


def result(
    model: str, translations: dict[int, Translation], failures: dict[int, str] | None = None
) -> PilotResult:
    return PilotResult(
        model=model,
        translations=translations,
        failures=failures or {},
        usage=Usage(1_000_000, 100_000),
        requests=3,
        refusals=0,
        truncations=1,
        errors=0,
        served_models=(model,),
        request_ids=("req_1",),
    )


def outcome(
    translations: dict[int, Translation], failures: dict[int, str], raw_text: str = ""
) -> BatchOutcome:
    return BatchOutcome(
        translations=translations,
        failures=failures,
        usage=Usage(10, 1),
        stop_reason="end_turn",
        request_id="req_1",
        served_model="claude-haiku-5-5",
        raw_text=raw_text,
    )


@pytest.fixture
def committed_fixture(db_url: str, monkeypatch: pytest.MonkeyPatch):
    """CLI는 자기 연결을 열기 때문에 샘플 사전을 커밋해 두고 끝나면 지운다."""
    with psycopg.connect(db_url) as setup, read_jmdict(FIXTURE) as (_, entries):
        upsert_entries(setup, entries, source_ver="2099-01-01")
    monkeypatch.setenv("DATABASE_URL", db_url)
    yield
    with psycopg.connect(db_url) as cleanup:
        cleanup.execute("DELETE FROM dict_entry WHERE id = ANY(%s)", (FIXTURE_IDS,))
        cleanup.execute("DELETE FROM dict_source_load WHERE version = '2099-01-01'")


# 파일 출력 -------------------------------------------------------------------


def test_writer_appends_each_outcome_immediately(tmp_path: Path) -> None:
    with open_pilot_writer(tmp_path, "claude-haiku-5-5", [CHIKU, SCRIPT]) as writer:
        writer.record(outcome({1: Translation(1, (SenseDecision(ko=("지구",)),))}, {}))
        written = (tmp_path / "claude-haiku-5-5.jsonl").read_text(encoding="utf-8")
        assert json.loads(written) == {
            "id": 1,
            "headwords": ["地区"],
            "readings": ["ちく"],
            "en": [["district"]],
            "senses": [{"ko": ["지구"]}],
        }
        writer.record(outcome({}, {2: "words"}, raw_text='{"entries": []}'))

    attempts = (tmp_path / "claude-haiku-5-5.failures.jsonl").read_text(encoding="utf-8")
    assert json.loads(attempts) == {
        "request_id": "req_1",
        "stop_reason": "end_turn",
        "served_model": "claude-haiku-5-5",
        "error": None,
        "failures": {"2": "words"},
        "raw_text": '{"entries": []}',
    }


def test_summary_records_settings_reasons_and_cost(tmp_path: Path) -> None:
    pilot = result(
        "claude-haiku-5-5", {1: Translation(1, (SenseDecision(ko=("지구",)),))}, {2: "refusal"}
    )

    write_pilot_summary(tmp_path, pilot, [CHIKU, SCRIPT], {"effort": "medium", "batch_size": 50})

    summary = json.loads((tmp_path / "claude-haiku-5-5.summary.json").read_text(encoding="utf-8"))
    assert summary["effort"] == "medium"
    assert summary["batch_size"] == 50
    assert summary["prompt_sha256"] == PROMPT_SHA256
    assert (summary["entries"], summary["translated"]) == (2, 1)
    assert summary["failed"] == {"2": "refusal"}
    assert summary["failure_reasons"] == {"refusal": 1}
    assert summary["senses_kept"] == 1
    assert summary["hidden_reasons"] == {}
    assert summary["truncations"] == 1
    assert summary["served_models"] == ["claude-haiku-5-5"]
    assert summary["cost_usd"] == 0.15


def test_review_page_is_blind_escapes_html_and_has_answer_key(tmp_path: Path) -> None:
    results = [
        result(
            "claude-sonnet-5-5",
            {
                1: Translation(1, (SenseDecision(ko=("지구",)),)),
                2: Translation(2, (SenseDecision(ko=("<b>",)),)),
            },
        ),
        result(
            "claude-haiku-5-5",
            {
                1: Translation(1, (SenseDecision(ko=("구역",)),)),
                2: Translation(2, (SenseDecision(ko=("b",)),)),
            },
        ),
    ]

    html = write_review_page(tmp_path, [CHIKU, SCRIPT], results, sample_size=10, seed=1).read_text(
        encoding="utf-8"
    )

    table = html.split('<table id="review">')[1].split("</table>")[0]
    assert "claude-" not in table  # 검수 표에는 모델 이름이 없다
    assert "<th>A</th><th>B</th>" in table
    assert "지구" in table and "구역" in table
    assert "<script>" not in table and "&lt;script&gt;" in table  # 사전 데이터는 이스케이프된다
    assert "&lt;b&gt;" in html
    answer_key = html.split("<details>")[1]
    assert "1: A = " in answer_key and "2: A = " in answer_key


def test_review_page_keeps_entries_one_model_failed(tmp_path: Path) -> None:
    results = [
        result("claude-sonnet-5-5", {1: Translation(1, (SenseDecision(ko=("지구",)),))}),
        result("claude-haiku-5-5", {}, {1: "refusal"}),
    ]

    html = write_review_page(tmp_path, [CHIKU], results, sample_size=10, seed=1).read_text(
        encoding="utf-8"
    )

    assert "지구" in html
    assert "실패 (refusal)" in html


# DB에서 대상 고르기 ------------------------------------------------------------


@pytest.mark.integration
def test_selects_by_newspaper_rank_in_order(conn: psycopg.Connection) -> None:
    with read_jmdict(FIXTURE) as (_, entries):
        upsert_entries(conn, entries, source_ver="2099-01-01")

    assert [e.id for e in select_pilot_entries(conn, max_nf_rank=2)] == [9000002]
    picked = select_pilot_entries(conn, max_nf_rank=3)
    assert [e.id for e in picked] == [9000002, 9000001]
    assert picked[1].senses[0]["en"] == ["district", "section"]
    assert [e.id for e in select_pilot_entries(conn, max_nf_rank=3, limit=1)] == [9000002]


# CLI ------------------------------------------------------------------------


@pytest.mark.integration
@pytest.mark.usefixtures("committed_fixture")
def test_cli_pilot_preflights_runs_models_in_parallel_and_writes_outputs(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    client = EchoClient()
    monkeypatch.setattr(cli, "_make_client", lambda: client)

    cli.main(["pilot-ko", "--max-nf-rank", "3", "--out", str(tmp_path), "--batch-size", "1"])

    # 모델마다 사전 점검 1번 + 항목 2개를 1개씩 = 3번
    assert sorted(client.models) == ["claude-haiku-5-5"] * 3 + ["claude-sonnet-5-5"] * 3
    (run_dir,) = tmp_path.iterdir()
    for model in ("claude-sonnet-5-5", "claude-haiku-5-5"):
        assert len((run_dir / f"{model}.jsonl").read_text(encoding="utf-8").splitlines()) == 2
        assert (run_dir / f"{model}.summary.json").exists()
    assert (run_dir / "review.html").exists()


@pytest.mark.integration
@pytest.mark.usefixtures("committed_fixture")
def test_cli_pilot_stops_before_spending_when_preflight_fails(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    client = EchoClient(fail_models=frozenset({"claude-haiku-5-5"}))
    monkeypatch.setattr(cli, "_make_client", lambda: client)

    with pytest.raises(SystemExit):
        cli.main(["pilot-ko", "--max-nf-rank", "3", "--out", str(tmp_path)])

    assert client.models == ["claude-sonnet-5-5", "claude-haiku-5-5"]  # 점검 2번만
    assert "BadRequestError 400" in caplog.text
    assert list(tmp_path.iterdir()) == []


@pytest.mark.integration
@pytest.mark.usefixtures("committed_fixture")
@pytest.mark.parametrize(
    "error",
    [api_error(401), TypeError("Could not resolve authentication method. Expected ...")],
)
def test_cli_pilot_explains_missing_or_bad_credentials(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, error: Exception
) -> None:
    monkeypatch.setattr(cli, "_make_client", lambda: RaisingClient(error))

    with pytest.raises(SystemExit):
        cli.main(["pilot-ko", "--max-nf-rank", "3"])

    assert "ANTHROPIC_API_KEY" in caplog.text


@pytest.mark.integration
@pytest.mark.usefixtures("committed_fixture")
def test_cli_pilot_does_not_hide_unrelated_type_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(cli, "_make_client", lambda: RaisingClient(TypeError("boom")))
    with pytest.raises(TypeError, match="boom"):
        cli.main(["pilot-ko", "--max-nf-rank", "3"])


@pytest.mark.integration
def test_cli_pilot_exits_when_nothing_matches(
    db_url: str, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("DATABASE_URL", db_url)

    with pytest.raises(SystemExit):
        cli.main(["pilot-ko", "--max-nf-rank", "0"])

    assert "load-jmdict" in caplog.text


def test_cli_pilot_reports_db_errors_without_connection_string(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://app:pa%zzword@localhost/yomuko")

    with pytest.raises(SystemExit):
        cli.main(["pilot-ko"])

    assert "pa%zzword" not in caplog.text


@pytest.mark.parametrize(
    "argv",
    [
        ["pilot-ko", "--models", "claude-opus-5-5"],
        ["pilot-ko", "--batch-size", "0"],
        ["pilot-ko", "--workers", "-1"],
    ],
)
def test_cli_pilot_rejects_bad_arguments(argv: list[str]) -> None:
    with pytest.raises(SystemExit):
        cli.main(argv)


def test_default_output_dir_is_inside_gitignored_worker_data() -> None:
    worker_root = Path(__file__).resolve().parents[2]
    assert worker_root / "data" / "pilot" == cli._DEFAULT_PILOT_DIR


# 저장된 실행에서 다시 읽기 · 검수 입력 ------------------------------------------------


def test_saved_run_loads_back_into_the_same_result(tmp_path: Path) -> None:
    original = result(
        "claude-haiku-5-5",
        {
            1: Translation(
                1,
                (
                    SenseDecision(
                        ko=(
                            "지구",
                            "구역",
                        )
                    ),
                ),
            )
        },
        {2: "words"},
    )
    with open_pilot_writer(tmp_path, "claude-haiku-5-5", [CHIKU, SCRIPT]) as writer:
        writer.record(outcome(original.translations, {}))
    write_pilot_summary(tmp_path, original, [CHIKU, SCRIPT], {"effort": "medium"})

    loaded = load_pilot_result(tmp_path, "claude-haiku-5-5")

    assert loaded.translations == original.translations
    assert loaded.failures == {2: "words"}
    assert loaded.usage == original.usage
    assert loaded.served_models == original.served_models


def test_review_page_collects_choices_and_maps_them_back_to_models(tmp_path: Path) -> None:
    results = [
        result("claude-sonnet-5-5", {1: Translation(1, (SenseDecision(ko=("지구",)),))}),
        result("claude-haiku-5-5", {1: Translation(1, (SenseDecision(ko=("구역",)),))}),
    ]

    html = write_review_page(tmp_path, [CHIKU], results, sample_size=10, seed=1).read_text(
        encoding="utf-8"
    )

    for choice in ("A", "same", "B", "both_wrong"):
        assert f'name="pick-1" value="{choice}"' in html
    assert 'data-order="' in html
    assert '<script type="application/json" id="models">' in html
    assert "copy-summary" in html


@pytest.mark.integration
@pytest.mark.usefixtures("committed_fixture")
def test_cli_pilot_review_rebuilds_page_from_saved_run(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(cli, "_make_client", lambda: EchoClient())
    cli.main(["pilot-ko", "--max-nf-rank", "3", "--out", str(tmp_path)])
    (run_dir,) = tmp_path.iterdir()
    (run_dir / "review.html").unlink()

    cli.main(["pilot-review", str(run_dir)])

    assert "data-order" in (run_dir / "review.html").read_text(encoding="utf-8")


def test_hidden_senses_are_saved_counted_and_shown(tmp_path: Path) -> None:
    decided = Translation(2, (SenseDecision(ko=("사랑",)), SenseDecision(hidden="abbreviation")))
    pilot = result("claude-haiku-5-5", {2: decided})
    entry = PilotEntry(
        2,
        ("愛",),
        ("あい",),
        (
            {"pos": ["n"], "en": ["love"], "ko": []},
            {"pos": ["n"], "en": ["Ireland"], "misc": ["abbr"], "ko": []},
        ),
    )
    with open_pilot_writer(tmp_path, "claude-haiku-5-5", [entry]) as writer:
        writer.record(outcome({2: decided}, {}))
    summary = write_pilot_summary(tmp_path, pilot, [entry], {})

    assert load_pilot_result(tmp_path, "claude-haiku-5-5").translations == {2: decided}
    assert summary["hidden_reasons"] == {"abbreviation": 1}
    html = write_review_page(tmp_path, [entry], [pilot], sample_size=5, seed=1).read_text(
        encoding="utf-8"
    )
    assert "숨김: abbreviation" in html
    assert "<span class=tag>abbr</span>" in html
