import json

import anthropic
import pytest

from tests.dictionary.fakes import FakeClient, answer, api_error, fake_response
from yomuko_worker.dictionary.translate import (
    OUTPUT_SCHEMA,
    SYSTEM_PROMPT,
    PilotEntry,
    Translation,
    Usage,
    build_user_message,
    parse_translations,
    run_pilot,
    translate_batch,
)

CHIKU = PilotEntry(
    id=1,
    headwords=("地区",),
    readings=("ちく",),
    senses=({"pos": ["n"], "en": ["district", "area"], "ko": []},),
)
HAJIMARU = PilotEntry(
    id=2,
    headwords=("始まる",),
    readings=("はじまる",),
    senses=(
        {"pos": ["v5r", "vi"], "en": ["to begin"], "ko": [], "misc": ["uk"]},
        {"pos": ["v5r", "vi"], "en": ["to date (from)"], "en_types": ["lit"], "ko": []},
    ),
)


def item(entry_id: int, *senses: object) -> dict:
    return {"id": entry_id, "senses": list(senses)}


def raw(*items: object) -> str:
    return json.dumps({"entries": list(items)}, ensure_ascii=False)


# 요청 만들기 -----------------------------------------------------------------


def test_user_message_numbers_senses_and_omits_korean_slot() -> None:
    lines = build_user_message([CHIKU, HAJIMARU]).splitlines()[1:]
    first, second = (json.loads(line) for line in lines)

    assert first == {
        "id": 1,
        "headwords": ["地区"],
        "readings": ["ちく"],
        "senses": [{"n": 1, "pos": ["n"], "en": ["district", "area"]}],
    }
    assert second["senses"][1] == {
        "n": 2,
        "pos": ["v5r", "vi"],
        "en": ["to date (from)"],
        "en_types": ["lit"],
    }


def test_prompt_and_schema_pin_down_the_contract() -> None:
    assert "Sino-Korean" in SYSTEM_PROMPT
    assert "Hangul" in SYSTEM_PROMPT
    assert "우체국" in SYSTEM_PROMPT  # 한자어를 지어내지 않도록 반례를 보여준다
    assert OUTPUT_SCHEMA["required"] == ["entries"]
    sense_schema = OUTPUT_SCHEMA["properties"]["entries"]["items"]["properties"]["senses"]["items"]
    assert sense_schema["required"] == ["n", "ko"]


# 응답 검증 -------------------------------------------------------------------


def test_accepts_translations_matching_ids_numbers_and_counts() -> None:
    good, failures = parse_translations(
        answer((1, [["지구", "구역"]]), (2, [["시작되다"], ["~부터 시작되다"]])), [CHIKU, HAJIMARU]
    )

    assert good == {
        1: Translation(id=1, ko=(("지구", "구역"),)),
        2: Translation(id=2, ko=(("시작되다",), ("~부터 시작되다",))),
    }
    assert failures == {}


@pytest.mark.parametrize(
    ("text", "reason"),
    [
        (raw(), "missing"),
        (raw(item(1)), "sense_count"),
        (raw(item(1, {"n": 2, "ko": ["지구"]})), "sense_order"),
        (raw(item(1, {"n": 1, "ko": []})), "words"),
        (raw(item(1, {"n": 1, "ko": [" "]})), "words"),
        (raw(item(1, {"n": 1, "ko": "지구"})), "words"),  # 문자열을 글자 단위로 받으면 안 된다
        (raw(item(1, {"n": 1, "ko": ["district"]})), "words"),  # 영어를 그대로 돌려줌
        (raw(item(1, {"n": 1, "ko": ["지구(地區)"]})), "words"),  # 한자 섞임
        (raw(item(1, {"n": 1, "ko": ["ちく"]})), "words"),
        (raw(item(1, {"n": 1, "ko": ["가", "나", "다", "라", "마"]})), "words"),
        (raw(item(1, {"n": 1, "ko": [1]})), "words"),
    ],
)
def test_flags_invalid_translations_with_a_reason(text: str, reason: str) -> None:
    good, failures = parse_translations(text, [CHIKU])
    assert good == {}
    assert failures == {1: reason}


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
    good, failures = parse_translations(text, [CHIKU, HAJIMARU])
    assert good == {}
    assert set(failures) == {1, 2}


def test_ignores_unknown_ids() -> None:
    good, failures = parse_translations(answer((99, [["뭐"]]), (1, [["지구"]])), [CHIKU])
    assert list(good) == [1]
    assert failures == {}


# API 호출 --------------------------------------------------------------------


def test_translate_batch_sends_schema_effort_and_adaptive_thinking() -> None:
    client = FakeClient(fake_response(answer((1, [["지구"]]))))

    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU])

    call = client.calls[0]
    assert call["model"] == "claude-haiku-5-5"
    assert call["system"] == SYSTEM_PROMPT
    assert call["thinking"] == {"type": "adaptive"}
    assert call["output_config"] == {
        "effort": "medium",
        "format": {"type": "json_schema", "schema": OUTPUT_SCHEMA},
    }
    assert outcome.translations == {1: Translation(id=1, ko=(("지구",),))}
    assert outcome.usage == Usage(input_tokens=1000, output_tokens=500)
    assert (outcome.request_id, outcome.served_model, outcome.error) == (
        "req_test",
        "claude-haiku-5-5",
        None,
    )


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens"])
def test_refusal_or_truncation_marks_whole_batch_and_keeps_raw_text(stop_reason: str) -> None:
    client = FakeClient(fake_response('{"entries": [', stop_reason=stop_reason))

    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU, HAJIMARU])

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

    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU, HAJIMARU])

    assert outcome.failures == {1: "error", 2: "error"}
    assert outcome.usage == Usage()
    assert outcome.error is not None and str(status) in outcome.error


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
        fake_response(answer((1, [["지구"]]))),  # 2가 빠짐
        fake_response(answer((2, [["시작되다"], ["~부터 시작되다"]]))),  # 2 단건 재시도
    )
    seen: list[tuple[int, ...]] = []

    result = run_pilot(
        client,
        "claude-haiku-5-5",
        "medium",
        [CHIKU, HAJIMARU],
        batch_size=50,
        workers=1,
        on_outcome=lambda outcome: seen.append(tuple(sorted(outcome.translations))),
    )

    assert set(result.translations) == {1, 2}
    assert result.failures == {}
    assert result.requests == 2
    assert result.usage == Usage(input_tokens=2000, output_tokens=1000)
    assert seen == [(1,), (2,)]


def test_run_pilot_keeps_successful_batches_when_another_batch_errors() -> None:
    client = FakeClient(
        fake_response(answer((1, [["지구"]]))),
        api_error(429),
        api_error(429),  # 단건 재시도도 실패
    )

    result = run_pilot(
        client, "claude-haiku-5-5", "medium", [CHIKU, HAJIMARU], batch_size=1, workers=1
    )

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


def test_connection_errors_become_retryable_outcomes() -> None:
    import httpx2

    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    client = FakeClient(anthropic.APIConnectionError(request=request))

    outcome = translate_batch(client, "claude-haiku-5-5", "medium", [CHIKU])

    assert outcome.failures == {1: "error"}
    assert outcome.error == "APIConnectionError"


def test_run_pilot_stops_and_cancels_pending_batches_on_authentication_error() -> None:
    client = FakeClient(api_error(401), *[fake_response(answer((2, [["뜻"], ["뜻"]])))] * 5)

    with pytest.raises(anthropic.AuthenticationError):
        run_pilot(client, "claude-haiku-5-5", "medium", [CHIKU, HAJIMARU], batch_size=1, workers=1)

    assert len(client.calls) <= 2  # 남은 묶음은 보내지 않는다
