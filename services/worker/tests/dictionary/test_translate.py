import json

import anthropic
import httpx2
import pytest

from tests.dictionary.fakes import FakeClient, api_error, fake_response
from yomuko_worker.dictionary.translate import (
    OUTPUT_SCHEMA,
    SYSTEM_PROMPT,
    PilotEntry,
    SenseDecision,
    Translation,
    Usage,
    build_user_message,
    parse_translations,
    rule_hidden_reason,
    run_pilot,
    translate_batch,
)

CHIKU = PilotEntry(
    id=1,
    headwords=("地区",),
    readings=("ちく",),
    senses=({"pos": ["n"], "en": ["district", "area"], "ko": []},),
)
AI = PilotEntry(
    id=2,
    headwords=("愛",),
    readings=("あい",),
    senses=(
        {"pos": ["n"], "en": ["love"], "ko": []},
        {"pos": ["n"], "en": ["craving"], "field": ["Buddh"], "ko": []},
        {"pos": ["n"], "en": ["olden love"], "misc": ["arch"], "ko": []},
        {"pos": ["n"], "en": ["Ireland"], "misc": ["abbr"], "stagk": ["愛"], "ko": []},
    ),
)
OLD = PilotEntry(
    id=3,
    headwords=("古",),
    readings=("いにしえ",),
    senses=({"pos": ["n"], "en": ["antiquity"], "misc": ["arch"], "ko": []},),
)


def keep(n: int, *words: str) -> dict:
    return {"n": n, "keep": True, "reason": "", "ko": list(words)}


def drop(n: int, reason: str) -> dict:
    return {"n": n, "keep": False, "reason": reason, "ko": []}


def raw(*items: tuple[int, list[dict]]) -> str:
    entries = [{"id": i, "senses": senses} for i, senses in items]
    return json.dumps({"entries": entries}, ensure_ascii=False)


AI_OK = (2, [keep(1, "사랑"), drop(2, "specialized"), drop(4, "abbreviation")])
AI_DECIDED = Translation(
    id=2,
    senses=(
        SenseDecision(ko=("사랑",)),
        SenseDecision(hidden="specialized"),
        SenseDecision(hidden="rule:arch"),
        SenseDecision(hidden="abbreviation"),
    ),
)


# 규칙 숨김 --------------------------------------------------------------------


def test_rule_hides_archaic_obsolete_and_rare_senses() -> None:
    assert rule_hidden_reason({"misc": ["arch"]}) == "rule:arch"
    assert rule_hidden_reason({"misc": ["uk", "obs"]}) == "rule:obs"
    assert rule_hidden_reason({"misc": ["rare"]}) == "rule:rare"
    assert rule_hidden_reason({"misc": ["abbr"]}) is None  # 약어는 모델이 판단
    assert rule_hidden_reason({"field": ["Buddh"]}) is None


# 요청 만들기 -----------------------------------------------------------------


def test_user_message_sends_tags_and_original_numbers_but_skips_rule_hidden_senses() -> None:
    (line,) = build_user_message([AI]).splitlines()[1:]

    assert json.loads(line)["senses"] == [
        {"n": 1, "pos": ["n"], "en": ["love"]},
        {"n": 2, "pos": ["n"], "en": ["craving"], "field": ["Buddh"]},
        {"n": 4, "pos": ["n"], "en": ["Ireland"], "misc": ["abbr"], "stagk": ["愛"]},
    ]


def test_prompt_and_schema_pin_down_the_contract() -> None:
    for phrase in ("Sino-Korean", "Hangul", "우체국", "Keep a sense when unsure", "abbr"):
        assert phrase in SYSTEM_PROMPT
    sense = OUTPUT_SCHEMA["properties"]["entries"]["items"]["properties"]["senses"]["items"]
    assert sense["required"] == ["n", "keep", "reason", "ko"]
    assert "abbreviation" in sense["properties"]["reason"]["enum"]


# 응답 검증 -------------------------------------------------------------------


def test_merges_model_decisions_with_rule_hidden_senses() -> None:
    good, failures = parse_translations(raw(AI_OK, (1, [keep(1, "지구", "구역")])), [AI, CHIKU])

    assert good == {
        2: AI_DECIDED,
        1: Translation(id=1, senses=(SenseDecision(ko=("지구", "구역")),)),
    }
    assert failures == {}


def test_dropped_sense_ignores_stray_words_and_defaults_empty_reason() -> None:
    sloppy = (
        2,
        [keep(1, "사랑"), {"n": 2, "keep": False, "reason": "", "ko": ["갈애"]}, drop(4, "x")],
    )

    good, _ = parse_translations(raw(sloppy), [AI])

    assert good[2].senses[1] == SenseDecision(hidden="other")
    assert good[2].senses[3] == SenseDecision(hidden="other")  # 알 수 없는 사유도 other


@pytest.mark.parametrize(
    ("senses", "reason"),
    [
        ([], "sense_count"),
        ([keep(1, "사랑"), drop(2, "specialized")], "sense_count"),
        ([keep(1, "사랑"), drop(3, "specialized"), drop(4, "abbreviation")], "sense_order"),
        (
            [keep(1, "사랑"), {"n": 2, "keep": "no", "reason": "", "ko": []}, drop(4, "other")],
            "sense_order",
        ),
        ([drop(1, "other"), drop(2, "specialized"), drop(4, "abbreviation")], "all_hidden"),
        ([keep(1), drop(2, "specialized"), drop(4, "abbreviation")], "words"),
        ([keep(1, "love"), drop(2, "specialized"), drop(4, "abbreviation")], "words"),
        ([keep(1, "사랑(愛)"), drop(2, "specialized"), drop(4, "abbreviation")], "words"),
        ([keep(1, "가", "나", "다", "라", "마"), drop(2, "other"), drop(4, "other")], "words"),
        (
            [{"n": 1, "keep": True, "reason": "", "ko": "사랑"}, drop(2, "x"), drop(4, "x")],
            "words",
        ),
    ],
)
def test_flags_invalid_decisions_with_a_reason(senses: list, reason: str) -> None:
    good, failures = parse_translations(raw((2, senses)), [AI])
    assert good == {}
    assert failures == {2: reason}


@pytest.mark.parametrize(
    "text",
    [
        "not json",
        "[1]",
        '{"entries": null}',
        '{"entries": "x"}',
        '{"entries": [1, null, {"id": [1]}, {"id": 1, "senses": null}]}',
    ],
)
def test_never_crashes_on_unexpected_shapes(text: str) -> None:
    good, failures = parse_translations(text, [CHIKU, AI])
    assert good == {}
    assert set(failures) == {1, 2}


def test_missing_entries_and_unknown_ids() -> None:
    good, failures = parse_translations(raw((99, [keep(1, "뭐")]), AI_OK), [CHIKU, AI])
    assert list(good) == [2]
    assert failures == {1: "missing"}


# API 호출 --------------------------------------------------------------------


def test_translate_batch_sends_schema_effort_and_adaptive_thinking() -> None:
    client = FakeClient(fake_response(raw(AI_OK)))

    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [AI])

    call = client.calls[0]
    assert call["model"] == "claude-haiku-5-5"
    assert call["system"] == SYSTEM_PROMPT
    assert call["thinking"] == {"type": "adaptive"}
    assert call["output_config"] == {
        "effort": "medium",
        "format": {"type": "json_schema", "schema": OUTPUT_SCHEMA},
    }
    assert outcome.translations == {2: AI_DECIDED}
    assert outcome.usage == Usage(input_tokens=1000, output_tokens=500)
    assert (outcome.request_id, outcome.served_model, outcome.error) == (
        "req_test",
        "claude-haiku-5-5",
        None,
    )


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens"])
def test_refusal_or_truncation_marks_whole_batch_and_keeps_raw_text(stop_reason: str) -> None:
    client = FakeClient(fake_response('{"entries": [', stop_reason=stop_reason))

    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU, AI])

    assert outcome.translations == {}
    assert outcome.failures == {1: stop_reason, 2: stop_reason}
    assert outcome.retry_ids == (1, 2)
    assert outcome.raw_text == '{"entries": ['


def test_response_without_text_block_is_retried() -> None:
    client = FakeClient(fake_response("", with_text_block=False))
    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU])
    assert outcome.failures == {1: "missing"}


@pytest.mark.parametrize("status", [400, 429, 500])
def test_api_errors_become_retryable_outcomes_instead_of_crashing(status: int) -> None:
    client = FakeClient(api_error(status))

    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU, AI])

    assert outcome.failures == {1: "error", 2: "error"}
    assert outcome.usage == Usage()
    assert outcome.error is not None and str(status) in outcome.error


def test_connection_errors_become_retryable_outcomes() -> None:
    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    client = FakeClient(anthropic.APIConnectionError(request=request))

    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU])

    assert outcome.failures == {1: "error"}
    assert outcome.error == "APIConnectionError"


def test_authentication_errors_still_propagate() -> None:
    client = FakeClient(api_error(401))
    with pytest.raises(anthropic.AuthenticationError):
        translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU])


def test_usage_cost_uses_model_rate_card() -> None:
    usage = Usage(input_tokens=2_000_000, output_tokens=1_000_000)
    assert usage.cost_usd("claude-sonnet-5-5") == pytest.approx(2 * 2.00 + 1 * 10.00)
    assert usage.cost_usd("claude-haiku-5-5") == pytest.approx(2 * 0.10 + 1 * 0.50)
    assert Usage(1, 2) + Usage(3, 4) == Usage(4, 6)
    with pytest.raises(KeyError):
        usage.cost_usd("claude-opus-5-5")


# 파일럿 실행 -----------------------------------------------------------------


def test_run_pilot_retries_failed_entries_one_by_one_and_streams_outcomes() -> None:
    client = FakeClient(
        fake_response(raw((1, [keep(1, "지구")]))),  # 2가 빠짐
        fake_response(raw(AI_OK)),  # 2 단건 재시도
    )
    seen: list[tuple[int, ...]] = []

    result = run_pilot(
        client,
        "claude-haiku-5-5",
        "medium",
        [CHIKU, AI],
        batch_size=50,
        workers=1,
        on_outcome=lambda outcome: seen.append(tuple(sorted(outcome.translations))),
    )

    assert set(result.translations) == {1, 2}
    assert result.failures == {}
    assert result.requests == 2
    assert result.usage == Usage(input_tokens=2000, output_tokens=1000)
    assert seen == [(1,), (2,)]


def test_run_pilot_resolves_fully_rule_hidden_entries_without_calling_the_api() -> None:
    client = FakeClient(fake_response(raw((1, [keep(1, "지구")]))))
    seen: list[tuple[int, ...]] = []

    result = run_pilot(
        client,
        "claude-haiku-5-5",
        "medium",
        [CHIKU, OLD],
        workers=1,
        on_outcome=lambda outcome: seen.append(tuple(sorted(outcome.translations))),
    )

    assert result.translations[3] == Translation(id=3, senses=(SenseDecision(hidden="rule:arch"),))
    assert "古" not in client.calls[0]["messages"][0]["content"]
    assert result.requests == 1
    assert (3,) in seen  # 규칙으로 끝난 항목도 파일에 남는다


def test_run_pilot_keeps_successful_batches_when_another_batch_errors() -> None:
    client = FakeClient(
        fake_response(raw((1, [keep(1, "지구")]))),
        api_error(429),
        api_error(429),  # 단건 재시도도 실패
    )

    result = run_pilot(client, "claude-haiku-5-5", "medium", [CHIKU, AI], batch_size=1, workers=1)

    assert set(result.translations) == {1}
    assert result.failures == {2: "error"}
    assert result.errors == 2


def test_run_pilot_counts_refusals_truncations_and_served_models() -> None:
    client = FakeClient(
        fake_response("", stop_reason="max_tokens"),
        fake_response("", stop_reason="refusal", model="claude-haiku-5-5-20990101"),
    )

    result = run_pilot(client, "claude-haiku-5-5", "medium", [CHIKU], batch_size=50, workers=1)

    assert result.translations == {}
    assert result.failures == {1: "refusal"}  # 마지막 시도의 사유
    assert (result.truncations, result.refusals) == (1, 1)
    assert result.served_models == ("claude-haiku-5-5", "claude-haiku-5-5-20990101")
    assert result.request_ids == ("req_test", "req_test")


def test_run_pilot_stops_and_cancels_pending_batches_on_authentication_error() -> None:
    client = FakeClient(api_error(401), *[fake_response(raw(AI_OK))] * 5)

    with pytest.raises(anthropic.AuthenticationError):
        run_pilot(client, "claude-haiku-5-5", "medium", [CHIKU, AI], batch_size=1, workers=1)

    assert len(client.calls) <= 2  # 남은 묶음은 보내지 않는다
