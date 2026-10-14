"""JMdict 항목의 한국어 뜻 생성 (task 1.3 파일럿, 1.4 전체 번역).

sense마다 먼저 학습자에게 필요한지 판단하고, 필요한 것만 번역한다. 걸러낸 sense는 지우지 않고
숨김 사유만 남긴다.

- 규칙: 고어·폐어·드문 뜻 태그(misc: arch, obs, obsc, rare)는 모델에 보내지 않고 바로 숨긴다.
- 모델: 나머지 sense를 JMdict 태그(misc, field, dial, stagk, stagr, info)와 함께 보내
  keep/reason/ko를 받는다. 응답 형식은 JSON 스키마(structured outputs)로 고정하고,
  ID·sense 번호·개수·뜻 단어(한글, 1~4개)를 검증해 맞지 않는 항목만 다시 요청한다.
- API 오류(429, 5xx, 400 등)는 묶음 단위 실패로 기록하고 실행을 이어 간다. 인증 오류만 즉시 멈춘다.

거절 시 다른 모델로 넘기는 서버 측 fallback은 쓰지 않는다. 모델 비교가 오염되고,
사용자가 고른 모델(Sonnet 5.5, Haiku 5.5) 밖으로 요청이 나갈 수 있기 때문이다.
"""

import hashlib
import json
import re
from collections.abc import Callable, Mapping, Sequence
from concurrent.futures import Future, ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from itertools import batched
from typing import Any, Protocol

import anthropic

# USD / 100만 토큰 (입력, 출력). Haiku 5.5는 프롬프트 10만 토큰 이하 요금.
MODEL_PRICES: Mapping[str, tuple[float, float]] = {
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}

MAX_TOKENS = 16000
MAX_WORDS_PER_SENSE = 4

# 규칙으로 바로 숨기는 misc 태그. 약어(abbr) 등 나머지는 문맥을 보고 모델이 판단한다
RULE_HIDE_MISC = ("arch", "obs", "obsc", "rare")

HIDE_REASONS = ("abbreviation", "archaic", "specialized", "proper_noun", "duplicate", "other")

SYSTEM_PROMPT = """\
You prepare Korean meanings for entries of JMdict, a Japanese-English dictionary, for Korean \
speakers who are learning Japanese by reading news and general media.

Each entry gives the Japanese headwords, their readings, and senses numbered by "n". Some \
sense numbers may be missing because those senses were already removed; return exactly the \
"n" values you were given. Each sense lists English glosses in "en". When "en_types" is \
present it runs parallel to "en": "expl" marks an explanation rather than a synonym, "lit" a \
literal translation, "fig" a figurative sense, "tm" a trademark, and an empty string a plain \
gloss. Senses may also carry JMdict tags: "misc" for usage (abbr abbreviation, col \
colloquial, hist historical term, hon honorific, hum humble, uk usually written in kana, \
sl slang, and so on), "field" for a domain (Buddh, math, sumo, baseball, and so on), "dial" \
for a dialect, "stagk" or "stagr" when the sense applies only to those spellings or readings, \
and "info" for a short note.

First decide, for each sense, whether such a learner needs it. Set "keep" to false and give \
a "reason" when the sense is:
- "abbreviation": a short form used only inside compounds or names, such as 愛 meaning \
Ireland (from 愛蘭)
- "archaic": archaic, obsolete, or purely historical usage not seen in modern text
- "specialized": jargon of a narrow field that general readers essentially never meet; keep \
field senses that do appear in news or everyday life, such as common economic, legal, \
medical, scientific, or sports terms
- "proper_noun": a proper-noun meaning better left to a name dictionary
- "duplicate": essentially the same meaning as another sense of this entry that you keep
- "other": any other reason the sense would mislead or confuse a learner
Keep a sense when unsure, and keep at least one sense per entry. For a kept sense, set \
"reason" to an empty string. For a dropped sense, leave "ko" empty.

For every kept sense, give one to four natural Korean equivalents of the Japanese word in \
that sense. Translate the Japanese word itself; use the English only to identify which sense \
is meant. When the word is Sino-Japanese and Korean uses the Sino-Korean word written with the \
same characters in that sense, list it first (図書館 → 도서관). When Korean does not use \
that Sino-Korean word, give the word Korean actually uses instead (郵便局 → 우체국, not \
우편국). When there is no single-word equivalent, as with particles, set phrases, or \
grammatical words, give one short Korean description instead.

Write Korean in Hangul only, with no hanja, kana, romanization, digits, or parenthesized \
notes. Give verbs and adjectives in their dictionary form ending in -다.

Return every entry you were given, with every sense you were given, in the same order."""

OUTPUT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "entries": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "integer"},
                    "senses": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "n": {"type": "integer"},
                                "keep": {"type": "boolean"},
                                "reason": {"type": "string", "enum": ["", *HIDE_REASONS]},
                                "ko": {"type": "array", "items": {"type": "string"}},
                            },
                            "required": ["n", "keep", "reason", "ko"],
                            "additionalProperties": False,
                        },
                    },
                },
                "required": ["id", "senses"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["entries"],
    "additionalProperties": False,
}

PROMPT_SHA256 = hashlib.sha256(
    (SYSTEM_PROMPT + json.dumps(OUTPUT_SCHEMA, sort_keys=True)).encode()
).hexdigest()

_PROMPT_SENSE_FIELDS = ("pos", "en", "en_types", "misc", "field", "dial", "stagk", "stagr", "info")
_HANGUL = re.compile(r"[가-힣]")
_KANA_OR_KANJI = re.compile(r"[぀-ヿ㐀-䶿一-鿿]")


class MessagesClient(Protocol):
    """anthropic.Anthropic과 테스트 대역이 함께 맞추는 최소 인터페이스."""

    @property
    def messages(self) -> Any: ...


@dataclass(frozen=True)
class PilotEntry:
    id: int
    headwords: tuple[str, ...]
    readings: tuple[str, ...]
    senses: tuple[Mapping[str, Any], ...]


@dataclass(frozen=True)
class SenseDecision:
    """sense 하나의 결과. 보여줄 sense는 ko, 숨길 sense는 hidden(사유)만 가진다."""

    ko: tuple[str, ...] = ()
    hidden: str | None = None


@dataclass(frozen=True)
class Translation:
    id: int
    senses: tuple[SenseDecision, ...]  # 원래 sense 순서·개수와 같다


@dataclass(frozen=True)
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0

    def __add__(self, other: "Usage") -> "Usage":
        return Usage(
            self.input_tokens + other.input_tokens, self.output_tokens + other.output_tokens
        )

    def cost_usd(self, model: str) -> float:
        input_price, output_price = MODEL_PRICES[model]
        return (self.input_tokens * input_price + self.output_tokens * output_price) / 1_000_000


@dataclass(frozen=True)
class BatchOutcome:
    translations: dict[int, Translation]
    # 항목 ID → 실패 사유: missing, sense_count, sense_order, words, all_hidden,
    # refusal, max_tokens, error
    failures: dict[int, str]
    usage: Usage
    stop_reason: str  # API stop_reason, 요청 자체가 실패하면 "error", 규칙만으로 끝나면 "rule"
    request_id: str | None
    served_model: str | None
    error: str | None = None
    raw_text: str = ""  # 실패가 있을 때만 진단용으로 남긴다

    @property
    def retry_ids(self) -> tuple[int, ...]:
        return tuple(self.failures)


@dataclass(frozen=True)
class PilotResult:
    model: str
    translations: dict[int, Translation]
    failures: dict[int, str]
    usage: Usage
    requests: int
    refusals: int
    truncations: int
    errors: int
    served_models: tuple[str, ...]
    request_ids: tuple[str, ...]

    @property
    def failed_ids(self) -> tuple[int, ...]:
        return tuple(self.failures)


def rule_hidden_reason(sense: Mapping[str, Any]) -> str | None:
    tags = set(sense.get("misc") or ())
    return next((f"rule:{tag}" for tag in RULE_HIDE_MISC if tag in tags), None)


def _model_senses(entry: PilotEntry) -> list[tuple[int, Mapping[str, Any]]]:
    """모델이 판단할 (원래 번호, sense) 목록. 규칙으로 숨긴 sense는 뺀다."""
    return [
        (n, sense) for n, sense in enumerate(entry.senses, 1) if rule_hidden_reason(sense) is None
    ]


def build_user_message(entries: Sequence[PilotEntry]) -> str:
    lines = [
        json.dumps(
            {
                "id": entry.id,
                "headwords": list(entry.headwords),
                "readings": list(entry.readings),
                "senses": [
                    {"n": n} | {key: sense[key] for key in _PROMPT_SENSE_FIELDS if sense.get(key)}
                    for n, sense in _model_senses(entry)
                ],
            },
            ensure_ascii=False,
        )
        for entry in entries
    ]
    return "\n".join(["Entries, one JSON object per line:", *lines])


def parse_translations(
    text: str, expected: Sequence[PilotEntry]
) -> tuple[dict[int, Translation], dict[int, str]]:
    """맞게 판단·번역된 항목과, 다시 요청할 항목의 실패 사유를 나눈다.

    어떤 입력에도 예외를 내지 않는다.
    """
    expected_by_id = {entry.id: entry for entry in expected}
    good: dict[int, Translation] = {}
    reasons: dict[int, str] = {}
    for item in _entries_of(text):
        entry_id = item.get("id")
        entry = expected_by_id.get(entry_id) if isinstance(entry_id, int) else None
        if entry is None or entry.id in good:
            continue
        translation, reason = _check_item(entry, item.get("senses"))
        if translation is not None:
            good[entry.id] = translation
            reasons.pop(entry.id, None)
        else:
            reasons.setdefault(entry.id, reason)
    failures = {e.id: reasons.get(e.id, "missing") for e in expected if e.id not in good}
    return good, failures


def _entries_of(text: str) -> list[dict[str, Any]]:
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return []
    items = data.get("entries") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return []
    return [item for item in items if isinstance(item, dict)]


def _check_item(entry: PilotEntry, senses: object) -> tuple[Translation | None, str]:
    expected_numbers = [n for n, _ in _model_senses(entry)]
    if not isinstance(senses, list) or len(senses) != len(expected_numbers):
        return None, "sense_count"
    decided: dict[int, SenseDecision] = {}
    for n, sense in zip(expected_numbers, senses, strict=True):
        if (
            not isinstance(sense, dict)
            or sense.get("n") != n
            or not isinstance(sense.get("keep"), bool)
        ):
            return None, "sense_order"
        if not sense["keep"]:
            reason = sense.get("reason")
            decided[n] = SenseDecision(hidden=reason if reason in HIDE_REASONS else "other")
            continue
        words = _valid_words(sense.get("ko"))
        if words is None:
            return None, "words"
        decided[n] = SenseDecision(ko=words)
    if decided and all(decision.hidden for decision in decided.values()):
        return None, "all_hidden"
    full = tuple(
        decided.get(n) or SenseDecision(hidden=rule_hidden_reason(sense))
        for n, sense in enumerate(entry.senses, 1)
    )
    return Translation(id=entry.id, senses=full), ""


def _valid_words(words: object) -> tuple[str, ...] | None:
    if not isinstance(words, list) or not all(isinstance(word, str) for word in words):
        return None
    cleaned = tuple(word.strip() for word in words if word.strip())
    if not 1 <= len(cleaned) <= MAX_WORDS_PER_SENSE:
        return None
    if any(not _HANGUL.search(word) or _KANA_OR_KANJI.search(word) for word in cleaned):
        return None
    return cleaned


def request_params(model: str, effort: str, entries: Sequence[PilotEntry]) -> dict[str, Any]:
    """Messages API 요청 본문. 일반 호출과 Batch API가 같은 값을 쓴다."""
    return {
        "model": model,
        "max_tokens": MAX_TOKENS,
        "system": SYSTEM_PROMPT,
        "messages": [{"role": "user", "content": build_user_message(entries)}],
        "thinking": {"type": "adaptive"},
        "output_config": {
            "effort": effort,
            "format": {"type": "json_schema", "schema": OUTPUT_SCHEMA},
        },
    }


def needs_model(entry: PilotEntry) -> bool:
    """규칙으로 숨기지 않은 sense가 하나라도 있으면 모델 판단이 필요하다."""
    return bool(_model_senses(entry))


def rule_only_translation(entry: PilotEntry) -> Translation:
    """모든 sense가 규칙으로 숨겨진 항목의 결과 (API를 부르지 않는다)."""
    return Translation(
        id=entry.id,
        senses=tuple(SenseDecision(hidden=rule_hidden_reason(s)) for s in entry.senses),
    )


def translate_batch(
    client: MessagesClient, model: str, effort: str, entries: Sequence[PilotEntry]
) -> BatchOutcome:
    every_id = [entry.id for entry in entries]
    try:
        response = client.messages.create(**request_params(model, effort, entries))
    except (anthropic.AuthenticationError, anthropic.PermissionDeniedError):
        raise  # 키 문제는 재시도해도 소용없다
    except anthropic.APIStatusError as exc:
        return _error_outcome(
            every_id, f"{type(exc).__name__} {exc.status_code}: {exc.message}", exc.request_id
        )
    except anthropic.APIError as exc:
        return _error_outcome(every_id, type(exc).__name__, None)

    usage = Usage(response.usage.input_tokens, response.usage.output_tokens)
    text = next((block.text for block in response.content if block.type == "text"), "")
    if response.stop_reason in ("refusal", "max_tokens"):
        good: dict[int, Translation] = {}
        failures = dict.fromkeys(every_id, response.stop_reason)
    else:
        good, failures = parse_translations(text, entries)
    return BatchOutcome(
        translations=good,
        failures=failures,
        usage=usage,
        stop_reason=response.stop_reason,
        request_id=getattr(response, "_request_id", None),
        served_model=response.model,
        raw_text=text if failures else "",
    )


def _error_outcome(ids: Sequence[int], error: str, request_id: str | None) -> BatchOutcome:
    return BatchOutcome(
        translations={},
        failures=dict.fromkeys(ids, "error"),
        usage=Usage(),
        stop_reason="error",
        request_id=request_id,
        served_model=None,
        error=error,
    )


def _rule_only_outcome(entries: Sequence[PilotEntry]) -> BatchOutcome:
    """모든 sense가 규칙으로 숨겨진 항목은 API를 부르지 않고 끝낸다."""
    translations = {entry.id: rule_only_translation(entry) for entry in entries}
    return BatchOutcome(
        translations=translations,
        failures={},
        usage=Usage(),
        stop_reason="rule",
        request_id=None,
        served_model=None,
    )


def run_pilot(
    client: MessagesClient,
    model: str,
    effort: str,
    entries: Sequence[PilotEntry],
    batch_size: int = 50,
    workers: int = 4,
    on_outcome: Callable[[BatchOutcome], None] | None = None,
) -> PilotResult:
    """묶음으로 판단·번역한 뒤, 실패한 항목만 한 개씩 한 번 더 요청한다.

    on_outcome은 묶음이 끝날 때마다 호출 스레드에서 불린다 (결과를 바로 파일에 쓰는 용도).
    """
    rule_only = [entry for entry in entries if not needs_model(entry)]
    to_model = [entry for entry in entries if needs_model(entry)]
    resolved = [_rule_only_outcome(rule_only)] if rule_only else []
    if on_outcome is not None:
        for outcome in resolved:
            on_outcome(outcome)

    chunks = list(batched(to_model, batch_size, strict=False))
    first = _run_batches(client, model, effort, chunks, workers, on_outcome)
    retry_ids = {entry_id for outcome in first for entry_id in outcome.failures}
    singles = [(entry,) for entry in to_model if entry.id in retry_ids]
    second = _run_batches(client, model, effort, singles, workers, on_outcome)

    calls = first + second
    outcomes = resolved + calls
    translations = {k: v for outcome in outcomes for k, v in outcome.translations.items()}
    last_reason: dict[int, str] = {}
    for outcome in outcomes:
        last_reason.update(outcome.failures)
    return PilotResult(
        model=model,
        translations=translations,
        failures={e.id: last_reason[e.id] for e in entries if e.id not in translations},
        usage=sum((outcome.usage for outcome in calls), Usage()),
        requests=len(calls),
        refusals=sum(outcome.stop_reason == "refusal" for outcome in calls),
        truncations=sum(outcome.stop_reason == "max_tokens" for outcome in calls),
        errors=sum(outcome.stop_reason == "error" for outcome in calls),
        served_models=tuple(sorted({o.served_model for o in calls if o.served_model})),
        request_ids=tuple(o.request_id for o in calls if o.request_id),
    )


def _run_batches(
    client: MessagesClient,
    model: str,
    effort: str,
    batches: Sequence[Sequence[PilotEntry]],
    workers: int,
    on_outcome: Callable[[BatchOutcome], None] | None,
) -> list[BatchOutcome]:
    if not batches:
        return []
    outcomes: list[BatchOutcome] = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures: list[Future[BatchOutcome]] = [
            pool.submit(translate_batch, client, model, effort, batch) for batch in batches
        ]
        try:
            for future in as_completed(futures):
                outcome = future.result()
                if on_outcome is not None:
                    on_outcome(outcome)
                outcomes.append(outcome)
        except BaseException:
            for future in futures:
                future.cancel()  # 인증 오류 등으로 멈출 때 남은 요청을 보내지 않는다
            raise
    return outcomes
