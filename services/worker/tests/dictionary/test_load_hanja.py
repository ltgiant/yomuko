from collections.abc import Iterator
from pathlib import Path

import psycopg
import pytest

from tests.dictionary.unihan_zip import SAMPLE_CHARS, VERSION, make_unihan_zip
from yomuko_worker.dictionary.cli import main
from yomuko_worker.dictionary.load_hanja import HanjaLoadStats, upsert_hanja
from yomuko_worker.dictionary.unihan import HanjaReading

pytestmark = pytest.mark.integration

SOURCE_VER = "Unicode 99.0.0 (2099-01-01)"
# 합성 샘플이 만드는 글자는 모두 한자 영역이라 사설 영역 글자로 로더만 따로 검사한다
A, B, C = "", "", ""


@pytest.fixture
def conn(conn: psycopg.Connection) -> psycopg.Connection:
    """삭제 수가 이미 적재된 데이터에 흔들리지 않게 비운다. 트랜잭션이 롤백되면 되돌아간다."""
    conn.execute("DELETE FROM hanja_reading")
    return conn


def sample() -> list[HanjaReading]:
    return [
        HanjaReading(A, ("가",)),
        HanjaReading(B, ("나", "다")),
        HanjaReading(C, ("라",), "kJapaneseOldVariant"),
    ]


def stored(conn: psycopg.Connection) -> dict[str, list[str]]:
    return dict(conn.execute("SELECT char, ko FROM hanja_reading").fetchall())


def test_inserts_new_rows(conn: psycopg.Connection) -> None:
    stats = upsert_hanja(conn, sample(), source_ver=SOURCE_VER)

    assert stats == HanjaLoadStats(total=3, inserted=3, updated=0, deleted=0, from_variants=1)
    assert stored(conn) == {A: ["가"], B: ["나", "다"], C: ["라"]}


def test_unchanged_reload_does_not_rewrite_rows(conn: psycopg.Connection) -> None:
    upsert_hanja(conn, sample(), source_ver=SOURCE_VER)
    before = conn.execute("SELECT xmin::text FROM hanja_reading WHERE char = %s", (A,)).fetchone()

    stats = upsert_hanja(conn, sample(), source_ver="Unicode 99.1.0 (2099-02-01)")

    assert stats == HanjaLoadStats(total=3, inserted=0, updated=0, deleted=0, from_variants=1)
    after = conn.execute("SELECT xmin::text FROM hanja_reading WHERE char = %s", (A,)).fetchone()
    assert after == before


def test_changed_reading_is_updated_and_unchanged_rows_are_kept(conn: psycopg.Connection) -> None:
    upsert_hanja(conn, sample(), source_ver=SOURCE_VER)
    before = conn.execute("SELECT xmin::text FROM hanja_reading WHERE char = %s", (A,)).fetchone()
    changed = [HanjaReading(A, ("가",)), HanjaReading(B, ("다", "나")), sample()[2]]

    stats = upsert_hanja(conn, changed, source_ver="Unicode 99.1.0 (2099-02-01)")

    assert (stats.inserted, stats.updated) == (0, 1)
    assert stored(conn)[B] == ["다", "나"]  # 읽기 순서도 값의 일부다
    after = conn.execute("SELECT xmin::text FROM hanja_reading WHERE char = %s", (A,)).fetchone()
    assert after == before


def test_deletes_rows_missing_from_new_file_and_reports_count(conn: psycopg.Connection) -> None:
    upsert_hanja(conn, sample(), source_ver=SOURCE_VER)

    stats = upsert_hanja(conn, sample()[:1], source_ver="Unicode 99.1.0 (2099-02-01)")

    assert (stats.total, stats.inserted, stats.updated, stats.deleted) == (1, 0, 0, 2)
    assert stored(conn) == {A: ["가"]}


def test_deletes_rows_that_were_never_in_a_previous_load(conn: psycopg.Connection) -> None:
    conn.execute("INSERT INTO hanja_reading (char, ko) VALUES (%s, %s)", (B, ["손으로 넣은 값"]))

    stats = upsert_hanja(conn, sample()[:1], source_ver=SOURCE_VER)

    assert stats.deleted == 1
    assert stored(conn) == {A: ["가"]}


def test_refuses_empty_load_instead_of_wiping_the_table(conn: psycopg.Connection) -> None:
    upsert_hanja(conn, sample(), source_ver=SOURCE_VER)

    with pytest.raises(ValueError, match="읽기"):
        upsert_hanja(conn, [], source_ver="Unicode 99.1.0 (2099-02-01)")

    assert set(stored(conn)) == {A, B, C}


def test_records_each_load_with_deleted_rows_as_stale(conn: psycopg.Connection) -> None:
    upsert_hanja(conn, sample(), source_ver=SOURCE_VER)
    upsert_hanja(conn, sample()[:2], source_ver="Unicode 99.1.0 (2099-02-01)")

    rows = conn.execute(
        """SELECT source, version, total, inserted, updated, ko_reset, reviewed_reset, stale
           FROM dict_source_load ORDER BY id DESC LIMIT 2"""
    ).fetchall()
    assert rows == [
        ("unihan", "Unicode 99.1.0 (2099-02-01)", 2, 0, 0, 0, 0, 1),
        ("unihan", SOURCE_VER, 3, 3, 0, 0, 0, 0),
    ]


def test_rejects_duplicate_character(conn: psycopg.Connection) -> None:
    with pytest.raises(ValueError, match="U\\+E000"):
        upsert_hanja(conn, [sample()[0], sample()[0]], source_ver=SOURCE_VER)


def test_requires_an_open_transaction(db_url: str) -> None:
    with psycopg.connect(db_url, autocommit=True) as autocommit_conn, pytest.raises(ValueError):
        upsert_hanja(autocommit_conn, sample(), source_ver=SOURCE_VER)


def test_rejects_multi_character_text_through_the_table_constraint(
    conn: psycopg.Connection,
) -> None:
    with pytest.raises(psycopg.errors.CheckViolation):
        upsert_hanja(conn, [HanjaReading("가나", ("가",))], source_ver=SOURCE_VER)


# CLI -------------------------------------------------------------------------


@pytest.fixture
def committed_cleanup(db_url: str) -> Iterator[None]:
    """CLI는 커밋하므로 샘플 글자와 적재 기록을 직접 지운다."""
    yield
    with psycopg.connect(db_url) as cleanup:
        cleanup.execute("DELETE FROM hanja_reading WHERE char = ANY(%s)", (SAMPLE_CHARS,))
        cleanup.execute("DELETE FROM dict_source_load WHERE version = %s", (VERSION,))


@pytest.mark.usefixtures("committed_cleanup")
def test_cli_loads_zip_and_commits(
    db_url: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", db_url)

    main(["load-unihan", str(make_unihan_zip(tmp_path / "Unihan.zip"))])

    with psycopg.connect(db_url) as check:
        rows = dict(
            check.execute(
                "SELECT char, ko FROM hanja_reading WHERE char = ANY(%s)", (SAMPLE_CHARS,)
            ).fetchall()
        )
        recorded = check.execute(
            "SELECT source, total, ko_reset, reviewed_reset FROM dict_source_load"
            " WHERE version = %s",
            (VERSION,),
        ).fetchall()
    assert len(rows) == len(SAMPLE_CHARS)
    assert rows["地"] == ["지"]
    assert rows["区"] == ["구"]  # 区는 구자체 區의 읽기를 빌린다
    assert recorded == [("unihan", len(SAMPLE_CHARS), 0, 0)]


@pytest.mark.usefixtures("committed_cleanup")
def test_cli_deletes_rows_absent_from_the_file_and_logs_the_count(
    db_url: str,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setenv("DATABASE_URL", db_url)
    caplog.set_level("INFO")
    with psycopg.connect(db_url) as setup:
        setup.execute("INSERT INTO hanja_reading (char, ko) VALUES (%s, %s)", (A, ["남은 값"]))

    try:
        main(["load-unihan", str(make_unihan_zip(tmp_path / "Unihan.zip"))])

        with psycopg.connect(db_url) as check:
            assert check.execute(
                "SELECT count(*) FROM hanja_reading WHERE char = %s", (A,)
            ).fetchone() == (0,)
            assert check.execute(
                "SELECT stale FROM dict_source_load WHERE version = %s", (VERSION,)
            ).fetchone() >= (1,)
        assert "삭제" in caplog.text
    finally:
        with psycopg.connect(db_url) as cleanup:
            cleanup.execute("DELETE FROM hanja_reading WHERE char = %s", (A,))


@pytest.mark.usefixtures("committed_cleanup")
def test_cli_leaves_database_untouched_when_variants_file_is_malformed(
    db_url: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("DATABASE_URL", db_url)
    path = make_unihan_zip(tmp_path / "Unihan.zip", variants="U+533A\tkJapaneseOldVariant\tbad\n")

    with pytest.raises(SystemExit) as exc:
        main(["load-unihan", str(path)])

    assert exc.value.code == 1
    assert "Unihan_Variants.txt" in caplog.text
    with psycopg.connect(db_url) as check:
        assert check.execute(
            "SELECT count(*) FROM hanja_reading WHERE char = ANY(%s)", (SAMPLE_CHARS,)
        ).fetchone() == (0,)
        assert check.execute(
            "SELECT count(*) FROM dict_source_load WHERE version = %s", (VERSION,)
        ).fetchone() == (0,)


@pytest.mark.usefixtures("committed_cleanup")
def test_cli_leaves_database_untouched_when_zip_is_truncated(
    db_url: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", db_url)
    whole = make_unihan_zip(tmp_path / "whole.zip").read_bytes()
    truncated = tmp_path / "Unihan.zip"
    truncated.write_bytes(whole[: len(whole) * 3 // 4])

    with pytest.raises(SystemExit) as exc:
        main(["load-unihan", str(truncated)])

    assert exc.value.code == 1
    with psycopg.connect(db_url) as check:
        assert check.execute(
            "SELECT count(*) FROM hanja_reading WHERE char = ANY(%s)", (SAMPLE_CHARS,)
        ).fetchone() == (0,)
