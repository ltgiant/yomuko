import gzip
from dataclasses import replace
from pathlib import Path

import psycopg
import pytest

from yomuko_worker.dictionary.cli import main
from yomuko_worker.dictionary.jmdict import Entry, read_jmdict
from yomuko_worker.dictionary.load import LoadStats, upsert_entries

pytestmark = pytest.mark.integration

FIXTURE = Path(__file__).parent / "fixtures" / "jmdict_sample.xml"
FIXTURE_IDS = [9000001, 9000002, 9000003, 9000004, 9000005]


@pytest.fixture(scope="module")
def sample() -> list[Entry]:
    with read_jmdict(FIXTURE) as (_, entries):
        return list(entries)


def senses_of(conn: psycopg.Connection, entry_id: int) -> tuple[list, str]:
    return conn.execute(
        "SELECT senses, ko_status FROM dict_entry WHERE id = %s", (entry_id,)
    ).fetchone()


def translate(conn: psycopg.Connection, entry_id: int, status: str = "done") -> None:
    """모든 sense의 ko를 채워 번역된 상태를 만든다."""
    conn.execute(
        """UPDATE dict_entry SET ko_status = %s, senses = (
             SELECT jsonb_agg(v || jsonb_build_object('ko', jsonb_build_array('뜻' || i))
                              ORDER BY i)
             FROM jsonb_array_elements(senses) WITH ORDINALITY t(v, i))
           WHERE id = %s""",
        (status, entry_id),
    )


def edited(sample: list[Entry], entry_id: int, **sense0_changes: object) -> list[Entry]:
    out = []
    for entry in sample:
        if entry.id == entry_id:
            first = replace(entry.senses[0], **sense0_changes)
            entry = replace(entry, senses=(first, *entry.senses[1:]))
        out.append(entry)
    return out


def test_inserts_new_entries(conn: psycopg.Connection, sample: list[Entry]) -> None:
    stats = upsert_entries(conn, sample, source_ver="2099-01-01")

    assert stats == LoadStats(total=5, inserted=5, updated=0, ko_reset=0, reviewed_reset=0, stale=0)
    row = conn.execute(
        "SELECT senses, ko_status, priority, nf_rank, source_ver FROM dict_entry WHERE id = 9000001"
    ).fetchone()
    assert row == (
        [{"pos": ["n"], "en": ["district", "section"], "ko": []}],
        "pending",
        ["news1", "nf03", "nf05"],
        3,
        "2099-01-01",
    )


def test_unchanged_reload_does_not_rewrite_rows(
    conn: psycopg.Connection, sample: list[Entry]
) -> None:
    upsert_entries(conn, sample, source_ver="2099-01-01")
    before = conn.execute("SELECT xmin::text FROM dict_entry WHERE id = 9000001").fetchone()

    stats = upsert_entries(conn, sample, source_ver="2099-02-01")

    assert stats == LoadStats(total=5, inserted=0, updated=0, ko_reset=0, reviewed_reset=0, stale=0)
    after = conn.execute(
        "SELECT xmin::text, source_ver FROM dict_entry WHERE id = 9000001"
    ).fetchone()
    assert after == (before[0], "2099-01-01")  # 바뀐 행만 갱신하므로 버전도 그대로


def test_metadata_change_updates_entry_and_keeps_korean(
    conn: psycopg.Connection, sample: list[Entry]
) -> None:
    upsert_entries(conn, sample, source_ver="2099-01-01")
    translate(conn, 9000002)

    stats = upsert_entries(
        conn, edited(sample, 9000002, pos=("n",), xref=("x",)), source_ver="2099-02-01"
    )

    assert stats == LoadStats(total=5, inserted=0, updated=1, ko_reset=0, reviewed_reset=0, stale=0)
    senses, ko_status = senses_of(conn, 9000002)
    assert senses[0]["pos"] == ["n"]
    assert senses[0]["xref"] == ["x"]
    assert [s["ko"] for s in senses] == [["뜻1"], ["뜻2"]]
    assert ko_status == "done"


def test_gloss_change_resets_korean_and_archives_old_translation(
    conn: psycopg.Connection, sample: list[Entry]
) -> None:
    upsert_entries(conn, sample, source_ver="2099-01-01")
    translate(conn, 9000001)

    stats = upsert_entries(
        conn, edited(sample, 9000001, en=("district", "area")), source_ver="2099-02-01"
    )

    assert stats == LoadStats(total=5, inserted=0, updated=1, ko_reset=1, reviewed_reset=0, stale=0)
    assert senses_of(conn, 9000001) == (
        [{"pos": ["n"], "en": ["district", "area"], "ko": []}],
        "pending",
    )
    archived = conn.execute(
        "SELECT ko_status, senses->0->'ko' FROM dict_entry_ko_history WHERE entry_id = 9000001"
    ).fetchall()
    assert archived == [("done", ["뜻1"])]


def test_reviewed_translation_reset_is_reported_separately(
    conn: psycopg.Connection, sample: list[Entry]
) -> None:
    upsert_entries(conn, sample, source_ver="2099-01-01")
    translate(conn, 9000001, status="reviewed")

    stats = upsert_entries(conn, edited(sample, 9000001, en=("zone",)), source_ver="2099-02-01")

    assert (stats.ko_reset, stats.reviewed_reset) == (1, 1)
    assert conn.execute(
        "SELECT ko_status FROM dict_entry_ko_history WHERE entry_id = 9000001"
    ).fetchall() == [("reviewed",)]


def test_small_batches_cover_every_entry(conn: psycopg.Connection, sample: list[Entry]) -> None:
    stats = upsert_entries(conn, sample, source_ver="2099-01-01", batch_size=2)

    assert (stats.total, stats.inserted) == (5, 5)
    count = conn.execute(
        "SELECT count(*) FROM dict_entry WHERE id = ANY(%s)", (FIXTURE_IDS,)
    ).fetchone()
    assert count == (5,)


def test_reports_entries_missing_from_new_file_without_deleting(
    conn: psycopg.Connection, sample: list[Entry]
) -> None:
    upsert_entries(conn, sample, source_ver="2099-01-01")

    stats = upsert_entries(conn, sample[:-1], source_ver="2099-02-01")

    assert stats.stale == 1
    assert conn.execute("SELECT count(*) FROM dict_entry WHERE id = 9000005").fetchone() == (1,)


def test_records_each_load(conn: psycopg.Connection, sample: list[Entry]) -> None:
    upsert_entries(conn, sample, source_ver="2099-01-01")

    row = conn.execute(
        """SELECT source, version, total, inserted, updated, ko_reset, reviewed_reset, stale
           FROM dict_source_load ORDER BY id DESC LIMIT 1"""
    ).fetchone()
    assert row == ("jmdict", "2099-01-01", 5, 5, 0, 0, 0, 0)


def test_rejects_duplicate_ent_seq(conn: psycopg.Connection, sample: list[Entry]) -> None:
    with pytest.raises(ValueError, match="9000001"):
        upsert_entries(conn, [sample[0], sample[0]], source_ver="2099-01-01")


def test_requires_an_open_transaction(db_url: str, sample: list[Entry]) -> None:
    with psycopg.connect(db_url, autocommit=True) as autocommit_conn, pytest.raises(ValueError):
        upsert_entries(autocommit_conn, sample, source_ver="2099-01-01")


def test_cli_loads_file_and_commits(db_url: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", db_url)
    try:
        main(["load-jmdict", str(FIXTURE)])
        with psycopg.connect(db_url) as check:
            count = check.execute(
                "SELECT count(*) FROM dict_entry WHERE id = ANY(%s)", (FIXTURE_IDS,)
            ).fetchone()
        assert count == (5,)
    finally:
        with psycopg.connect(db_url) as cleanup:
            cleanup.execute("DELETE FROM dict_entry WHERE id = ANY(%s)", (FIXTURE_IDS,))
            cleanup.execute("DELETE FROM dict_source_load WHERE version = '2099-01-01'")


def test_cli_leaves_database_untouched_when_file_is_truncated(
    db_url: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", db_url)
    truncated = tmp_path / "truncated.xml.gz"
    data = gzip.compress(FIXTURE.read_bytes())
    truncated.write_bytes(data[: len(data) * 3 // 4])

    with pytest.raises(SystemExit) as exc:
        main(["load-jmdict", str(truncated)])

    assert exc.value.code == 1
    with psycopg.connect(db_url) as check:
        assert check.execute(
            "SELECT count(*) FROM dict_entry WHERE id = ANY(%s)", (FIXTURE_IDS,)
        ).fetchone() == (0,)


def test_reload_applies_a_new_en_hash_version_even_when_the_source_is_unchanged(
    conn: psycopg.Connection, sample: list[Entry]
) -> None:
    upsert_entries(conn, sample, source_ver="2099-01-01")
    conn.execute("UPDATE dict_entry SET en_hash = 'v1:old' WHERE id = 9000001")

    stats = upsert_entries(conn, sample, source_ver="2099-01-01")

    assert stats.updated == 1
    (en_hash,) = conn.execute("SELECT en_hash FROM dict_entry WHERE id = 9000001").fetchone()
    assert en_hash.startswith("v2:")
