"""JMdict 항목을 dict_entry에 upsert 한다.

- 원문 전체 해시(source_hash)가 같은 행은 다시 쓰지 않는다.
- 영어 뜻 해시(en_hash)가 같으면 메타데이터만 갱신하고 한국어 뜻(ko)을 sense 순서대로 이어 붙인다.
- 영어 뜻이 바뀌면 기존 번역을 dict_entry_ko_history에 보관한 뒤 ko를 비우고 pending으로 되돌린다.
- 원본에서 사라진 항목은 지우지 않고 수(stale)만 센다. 적재마다 dict_source_load에 기록한다.

호출자가 연 트랜잭션 안에서 실행한다 (임시 테이블이 커밋 시 사라진다).
"""

from collections.abc import Iterable
from dataclasses import dataclass
from itertools import batched

import psycopg
from psycopg.types.json import Jsonb

from yomuko_worker.dictionary.jmdict import Entry

_CREATE_TEMP_TABLES = """
CREATE TEMP TABLE IF NOT EXISTS dict_entry_stage (
  id integer PRIMARY KEY,
  headwords text[] NOT NULL,
  readings text[] NOT NULL,
  senses jsonb NOT NULL,
  en_hash text NOT NULL,
  source_hash text NOT NULL,
  priority text[] NOT NULL,
  nf_rank smallint,
  source_ver text NOT NULL
) ON COMMIT DROP;
CREATE TEMP TABLE IF NOT EXISTS dict_entry_seen (id integer PRIMARY KEY) ON COMMIT DROP;
TRUNCATE dict_entry_seen;
"""

_COPY_STAGE = (
    "COPY dict_entry_stage (id, headwords, readings, senses, en_hash, source_hash,"
    " priority, nf_rank, source_ver) FROM STDIN"
)

_MARK_SEEN = "INSERT INTO dict_entry_seen (id) SELECT id FROM dict_entry_stage"

_COUNT_CHANGES = """
SELECT count(*) FILTER (WHERE d.id IS NULL),
       count(*) FILTER (WHERE d.id IS NOT NULL
                          AND (d.source_hash <> s.source_hash OR d.en_hash <> s.en_hash))
FROM dict_entry_stage s LEFT JOIN dict_entry d USING (id)
"""

_ARCHIVE_STALE_TRANSLATIONS = """
WITH archived AS (
  INSERT INTO dict_entry_ko_history (entry_id, en_hash, senses, ko_status)
  SELECT d.id, d.en_hash, d.senses, d.ko_status
  FROM dict_entry d JOIN dict_entry_stage s USING (id)
  WHERE d.en_hash <> s.en_hash AND d.ko_status IN ('done', 'reviewed')
  RETURNING ko_status
)
SELECT count(*), count(*) FILTER (WHERE ko_status = 'reviewed') FROM archived
"""

_UPSERT = """
INSERT INTO dict_entry
  (id, headwords, readings, senses, en_hash, source_hash, priority, nf_rank, source_ver)
SELECT id, headwords, readings, senses, en_hash, source_hash, priority, nf_rank, source_ver
FROM dict_entry_stage
ON CONFLICT (id) DO UPDATE SET
  headwords   = EXCLUDED.headwords,
  readings    = EXCLUDED.readings,
  priority    = EXCLUDED.priority,
  nf_rank     = EXCLUDED.nf_rank,
  source_ver  = EXCLUDED.source_ver,
  source_hash = EXCLUDED.source_hash,
  senses = CASE
    WHEN dict_entry.en_hash = EXCLUDED.en_hash THEN COALESCE((
      SELECT jsonb_agg(n.v || jsonb_build_object('ko', COALESCE(o.v -> 'ko', '[]'::jsonb))
                       ORDER BY n.i)
      FROM jsonb_array_elements(EXCLUDED.senses) WITH ORDINALITY AS n (v, i)
      LEFT JOIN jsonb_array_elements(dict_entry.senses) WITH ORDINALITY AS o (v, i) USING (i)
    ), '[]'::jsonb)
    ELSE EXCLUDED.senses
  END,
  ko_status = CASE WHEN dict_entry.en_hash = EXCLUDED.en_hash
                   THEN dict_entry.ko_status ELSE 'pending' END,
  en_hash = EXCLUDED.en_hash
WHERE dict_entry.source_hash IS DISTINCT FROM EXCLUDED.source_hash
   OR dict_entry.en_hash IS DISTINCT FROM EXCLUDED.en_hash  -- 해시 방식이 바뀐 경우
"""

_COUNT_STALE = """
SELECT count(*) FROM dict_entry d
WHERE NOT EXISTS (SELECT 1 FROM dict_entry_seen s WHERE s.id = d.id)
"""

_RECORD_LOAD = """
INSERT INTO dict_source_load
  (source, version, total, inserted, updated, ko_reset, reviewed_reset, stale)
VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
"""


@dataclass(frozen=True)
class LoadStats:
    total: int
    inserted: int
    updated: int
    ko_reset: int
    reviewed_reset: int
    stale: int


def upsert_entries(
    conn: psycopg.Connection,
    entries: Iterable[Entry],
    source_ver: str,
    batch_size: int = 5000,
    source: str = "jmdict",
) -> LoadStats:
    if conn.autocommit:
        raise ValueError("트랜잭션 안에서 호출해야 합니다 (autocommit 연결은 쓸 수 없음)")
    total = inserted = updated = ko_reset = reviewed_reset = 0
    seen_ids: set[int] = set()
    with conn.cursor() as cur:
        cur.execute(_CREATE_TEMP_TABLES)
        for batch in batched(entries, batch_size, strict=False):
            cur.execute("TRUNCATE dict_entry_stage")
            with cur.copy(_COPY_STAGE) as copy:
                for entry in batch:
                    if entry.id in seen_ids:
                        raise ValueError(f"중복 ent_seq: {entry.id}")
                    seen_ids.add(entry.id)
                    copy.write_row(_stage_row(entry, source_ver))
            cur.execute(_MARK_SEEN)
            new, changed = cur.execute(_COUNT_CHANGES).fetchone() or (0, 0)
            reset, reviewed = cur.execute(_ARCHIVE_STALE_TRANSLATIONS).fetchone() or (0, 0)
            cur.execute(_UPSERT)
            total += len(batch)
            inserted += new
            updated += changed
            ko_reset += reset
            reviewed_reset += reviewed
        (stale,) = cur.execute(_COUNT_STALE).fetchone() or (0,)
        stats = LoadStats(total, inserted, updated, ko_reset, reviewed_reset, stale)
        cur.execute(
            _RECORD_LOAD,
            (source, source_ver, total, inserted, updated, ko_reset, reviewed_reset, stale),
        )
    return stats


def _stage_row(entry: Entry, source_ver: str) -> tuple[object, ...]:
    return (
        entry.id,
        list(entry.headwords),
        list(entry.readings),
        Jsonb(entry.senses_json()),
        entry.en_hash(),
        entry.source_hash(),
        list(entry.priority),
        entry.nf_rank,
        source_ver,
    )
