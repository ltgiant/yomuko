"""Unihan 한자 읽기를 hanja_reading에 upsert 한다.

- 임시 테이블에 COPY 한 뒤 INSERT … ON CONFLICT로 반영하고, 읽기(ko)가 실제로 바뀐 행만 다시 쓴다.
- hanja_reading은 전부 Unihan에서 만들어지는 파생 표라 이번 적재에 없는 글자는 지운다
  (같은 트랜잭션 안의 DELETE). 지운 수는 dict_source_load.stale에 기록한다.
  읽기가 하나도 없는 입력은 표를 통째로 비우게 되므로 거부한다.
- 적재마다 dict_source_load에 기록한다 (한국어 번역이 없는 표라 ko_reset과 reviewed_reset은 늘 0).

호출자가 연 트랜잭션 안에서 실행한다 (임시 테이블이 커밋 시 사라진다).
"""

from collections.abc import Iterable
from dataclasses import dataclass

import psycopg

from yomuko_worker.dictionary.unihan import HanjaReading

_CREATE_TEMP_TABLE = """
CREATE TEMP TABLE IF NOT EXISTS hanja_reading_stage (
  char text PRIMARY KEY,
  ko text[] NOT NULL
) ON COMMIT DROP;
TRUNCATE hanja_reading_stage;
"""

_COPY_STAGE = "COPY hanja_reading_stage (char, ko) FROM STDIN"

_COUNT_CHANGES = """
SELECT count(*) FILTER (WHERE h.char IS NULL),
       count(*) FILTER (WHERE h.char IS NOT NULL AND h.ko IS DISTINCT FROM s.ko)
FROM hanja_reading_stage s LEFT JOIN hanja_reading h USING (char)
"""

_UPSERT = """
INSERT INTO hanja_reading (char, ko)
SELECT char, ko FROM hanja_reading_stage
ON CONFLICT (char) DO UPDATE SET ko = EXCLUDED.ko
WHERE hanja_reading.ko IS DISTINCT FROM EXCLUDED.ko
"""

_DELETE_MISSING = """
DELETE FROM hanja_reading h
WHERE NOT EXISTS (SELECT 1 FROM hanja_reading_stage s WHERE s.char = h.char)
"""

_RECORD_LOAD = """
INSERT INTO dict_source_load
  (source, version, total, inserted, updated, ko_reset, reviewed_reset, stale)
VALUES ('unihan', %s, %s, %s, %s, 0, 0, %s)
"""


@dataclass(frozen=True)
class HanjaLoadStats:
    total: int
    inserted: int
    updated: int
    deleted: int
    # total 중 글자 자신의 읽기가 없어 이형자에서 빌린 수 (기록용이며 DB에는 저장하지 않는다)
    from_variants: int


def upsert_hanja(
    conn: psycopg.Connection, rows: Iterable[HanjaReading], source_ver: str
) -> HanjaLoadStats:
    if conn.autocommit:
        raise ValueError("트랜잭션 안에서 호출해야 합니다 (autocommit 연결은 쓸 수 없음)")
    total = from_variants = 0
    seen: set[str] = set()
    with conn.cursor() as cur:
        cur.execute(_CREATE_TEMP_TABLE)
        with cur.copy(_COPY_STAGE) as copy:
            for row in rows:
                if row.char in seen:
                    raise ValueError(f"중복 글자: {row.char} (U+{ord(row.char[0]):04X})")
                seen.add(row.char)
                copy.write_row((row.char, list(row.ko)))
                total += 1
                from_variants += row.variant_field is not None
        if total == 0:
            raise ValueError("적재할 한자 읽기가 하나도 없습니다")
        inserted, updated = cur.execute(_COUNT_CHANGES).fetchone() or (0, 0)
        cur.execute(_UPSERT)
        deleted = cur.execute(_DELETE_MISSING).rowcount
        cur.execute(_RECORD_LOAD, (source_ver, total, inserted, updated, deleted))
    return HanjaLoadStats(total, inserted, updated, deleted, from_variants)
