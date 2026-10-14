"""JMdict-ko 전체 생성 (task 1.4): Anthropic Message Batches로 제출하고, 끝나면 수거해 DB에 쓴다.

- 제출(submit_batch): ko_status = pending 항목을 고른다. 모든 sense가 규칙 숨김인 항목은 API 없이
  바로 done. 나머지는 묶음 단위 요청으로 배치 하나를 만들고 항목을 queued로 바꾼다. 요청별 항목과
  en_hash를 dict_translation_batch에 남겨 중간에 끊겨도 이어서 수거할 수 있다.
- 수거(collect_batches): 끝난 배치의 결과를 파일럿과 같은 규칙(translate.parse_translations)으로
  검증한다. 통과한 항목은 sense마다 ko 또는 hidden(사유)을 쓰고 done, 실패한 항목은 pending으로
  돌려 다음 제출에 다시 들어가게 한다. 제출 뒤 영어 원문(en_hash)이 바뀐 항목은 쓰지 않는다.

호출자가 연 트랜잭션 안에서 실행하고, 커밋은 호출자가 한다.
"""

from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from itertools import batched
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from yomuko_worker.dictionary.translate import (
    PROMPT_SHA256,
    MessagesClient,
    PilotEntry,
    Translation,
    Usage,
    needs_model,
    parse_translations,
    request_params,
    rule_only_translation,
)

BATCH_DISCOUNT = 0.5  # Message Batches는 정가의 50%
MAX_REQUESTS_PER_BATCH = 100_000

_SELECT_PENDING = """
SELECT id, headwords, readings, senses, en_hash
FROM dict_entry
WHERE ko_status = 'pending'
ORDER BY nf_rank NULLS LAST, id
LIMIT %s
"""

_SELECT_ENTRIES = """
SELECT id, headwords, readings, senses, en_hash, ko_status
FROM dict_entry
WHERE id = ANY(%s)
"""

_WRITE_TRANSLATION = """
UPDATE dict_entry SET senses = %s, ko_status = 'done'
WHERE id = %s AND en_hash = %s AND ko_status = %s
"""

_RETURN_TO_PENDING = (
    "UPDATE dict_entry SET ko_status = 'pending' WHERE id = %s AND ko_status = 'queued'"
)

_RECORD_BATCH = """
INSERT INTO dict_translation_batch
  (provider_batch_id, model, effort, prompt_sha256, requests, request_count, entry_count)
VALUES (%s, %s, %s, %s, %s, %s, %s)
"""


@dataclass(frozen=True)
class SubmitStats:
    provider_batch_id: str | None
    requests: int
    entries: int  # 이번에 처리한 항목 수 (규칙만으로 끝난 항목 포함)
    rule_only: int


@dataclass(frozen=True)
class CollectStats:
    provider_batch_id: str
    ended: bool
    translated: int = 0
    failed: int = 0
    stale: int = 0  # 제출 뒤 en_hash나 상태가 바뀌어 쓰지 않은 항목
    failure_reasons: dict[str, int] = field(default_factory=dict)
    usage: Usage = field(default_factory=Usage)
    cost_usd: float = 0.0


def merge_senses(
    senses: Sequence[Mapping[str, Any]], translation: Translation
) -> list[dict[str, Any]]:
    """DB senses에 sense별 결과를 덮어쓴 새 목록 (입력은 바꾸지 않는다)."""
    if len(senses) != len(translation.senses):
        raise ValueError(f"sense 개수가 다릅니다: {translation.id}")
    merged = []
    for sense, decision in zip(senses, translation.senses, strict=True):
        updated = {key: value for key, value in sense.items() if key != "hidden"}
        updated["ko"] = list(decision.ko)
        if decision.hidden is not None:
            updated["hidden"] = decision.hidden
        merged.append(updated)
    return merged


def submit_batch(
    conn: psycopg.Connection,
    client: MessagesClient,
    model: str,
    effort: str,
    limit: int | None = None,
    batch_size: int = 50,
    preflight: Callable[[PilotEntry], None] | None = None,
) -> SubmitStats:
    """pending 항목을 배치로 제출한다. preflight는 배치를 만들기 전에 항목 하나로 불린다."""
    rows = conn.execute(_SELECT_PENDING, (limit,)).fetchall()
    entries = [(_entry(row), row[4]) for row in rows]

    rule_only = [(entry, en_hash) for entry, en_hash in entries if not needs_model(entry)]
    for entry, en_hash in rule_only:
        _write(conn, entry.senses, rule_only_translation(entry), en_hash, expected="pending")

    to_model = [(entry, en_hash) for entry, en_hash in entries if needs_model(entry)]
    if not to_model:
        return SubmitStats(None, 0, len(rule_only), len(rule_only))
    chunks = list(batched(to_model, batch_size, strict=False))
    if len(chunks) > MAX_REQUESTS_PER_BATCH:
        raise ValueError(f"배치 하나에 요청은 {MAX_REQUESTS_PER_BATCH}개까지입니다")

    if preflight is not None:
        preflight(to_model[0][0])
    requests = [
        {
            "custom_id": f"r{index:06d}",
            "params": request_params(model, effort, [entry for entry, _ in chunk]),
        }
        for index, chunk in enumerate(chunks)
    ]
    batch = client.messages.batches.create(requests=requests)
    mapping = {
        request["custom_id"]: [[entry.id, en_hash] for entry, en_hash in chunk]
        for request, chunk in zip(requests, chunks, strict=True)
    }
    conn.execute(
        _RECORD_BATCH,
        (batch.id, model, effort, PROMPT_SHA256, Jsonb(mapping), len(requests), len(to_model)),
    )
    conn.execute(
        "UPDATE dict_entry SET ko_status = 'queued' WHERE id = ANY(%s) AND ko_status = 'pending'",
        ([entry.id for entry, _ in to_model],),
    )
    return SubmitStats(batch.id, len(requests), len(entries), len(rule_only))


def collect_batches(conn: psycopg.Connection, client: MessagesClient) -> list[CollectStats]:
    """아직 수거하지 않은 배치를 모두 확인하고, 끝난 것만 수거한다."""
    open_batches = conn.execute(
        "SELECT id, provider_batch_id, model, requests FROM dict_translation_batch"
        " WHERE status = 'submitted' ORDER BY id"
    ).fetchall()
    return [_collect_one(conn, client, *row) for row in open_batches]


def _collect_one(
    conn: psycopg.Connection,
    client: MessagesClient,
    row_id: int,
    provider_batch_id: str,
    model: str,
    mapping: Mapping[str, list[list[Any]]],
) -> CollectStats:
    if client.messages.batches.retrieve(provider_batch_id).processing_status != "ended":
        return CollectStats(provider_batch_id, ended=False)

    all_ids = [entry_id for pairs in mapping.values() for entry_id, _ in pairs]
    current = {row[0]: row for row in conn.execute(_SELECT_ENTRIES, (all_ids,)).fetchall()}
    usage = Usage()
    translated = stale = 0
    reasons: Counter[str] = Counter()

    for result in client.messages.batches.results(provider_batch_id):
        pairs = mapping.get(result.custom_id, [])
        entries = [_entry(current[entry_id]) for entry_id, _ in pairs if entry_id in current]
        hashes = {entry_id: en_hash for entry_id, en_hash in pairs}
        good, failures = _read_result(result, entries)
        if result.result.type == "succeeded":
            message_usage = result.result.message.usage
            usage = usage + Usage(message_usage.input_tokens, message_usage.output_tokens)
        for entry in entries:
            translation = good.get(entry.id)
            if translation is None:
                reasons[failures.get(entry.id, "missing")] += 1
                conn.execute(_RETURN_TO_PENDING, (entry.id,))
            elif _write(conn, entry.senses, translation, hashes[entry.id], expected="queued"):
                translated += 1
            else:
                stale += 1

    failed = sum(reasons.values())
    cost = usage.cost_usd(model) * BATCH_DISCOUNT
    conn.execute(
        """UPDATE dict_translation_batch SET status = 'collected', collected_at = now(),
             translated = %s, failed = %s, input_tokens = %s, output_tokens = %s, cost_usd = %s
           WHERE id = %s""",
        (translated, failed, usage.input_tokens, usage.output_tokens, round(cost, 4), row_id),
    )
    return CollectStats(
        provider_batch_id,
        ended=True,
        translated=translated,
        failed=failed,
        stale=stale,
        failure_reasons=dict(reasons),
        usage=usage,
        cost_usd=cost,
    )


def _read_result(
    result: Any, entries: Sequence[PilotEntry]
) -> tuple[dict[int, Translation], dict[int, str]]:
    every_id = [entry.id for entry in entries]
    if result.result.type != "succeeded":
        return {}, dict.fromkeys(every_id, result.result.type)  # errored, canceled, expired
    message = result.result.message
    if message.stop_reason in ("refusal", "max_tokens"):
        return {}, dict.fromkeys(every_id, message.stop_reason)
    text = next((block.text for block in message.content if block.type == "text"), "")
    return parse_translations(text, entries)


def _write(
    conn: psycopg.Connection,
    senses: Sequence[Mapping[str, Any]],
    translation: Translation,
    en_hash: str,
    expected: str,
) -> bool:
    cursor = conn.execute(
        _WRITE_TRANSLATION,
        (Jsonb(merge_senses(senses, translation)), translation.id, en_hash, expected),
    )
    return cursor.rowcount == 1


def _entry(row: Sequence[Any]) -> PilotEntry:
    return PilotEntry(
        id=row[0], headwords=tuple(row[1]), readings=tuple(row[2]), senses=tuple(row[3])
    )
