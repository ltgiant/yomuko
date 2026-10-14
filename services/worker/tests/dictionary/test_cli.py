from pathlib import Path

import pytest

from tests.dictionary.unihan_zip import make_unihan_zip
from yomuko_worker.dictionary.cli import main

FIXTURE = Path(__file__).parent / "fixtures" / "jmdict_sample.xml"


def run_expecting_exit(argv: list[str]) -> int | str | None:
    with pytest.raises(SystemExit) as exc:
        main(argv)
    return exc.value.code


def test_missing_file_exits_with_error(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    missing = tmp_path / "nope.xml.gz"

    assert run_expecting_exit(["load-jmdict", str(missing)]) == 1
    assert "nope.xml.gz" in caplog.text


def test_file_without_version_comment_is_rejected(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    path = tmp_path / "noversion.xml"
    path.write_text(
        FIXTURE.read_text(encoding="utf-8").replace("<!-- JMdict created: 2099-01-01 -->", ""),
        encoding="utf-8",
    )

    assert run_expecting_exit(["load-jmdict", str(path)]) == 1
    assert "버전" in caplog.text


def test_database_errors_do_not_leak_connection_string(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://app:pa%zzword@localhost/yomuko")

    assert run_expecting_exit(["load-jmdict", str(FIXTURE)]) == 1
    assert "pa%zzword" not in caplog.text
    assert "DB" in caplog.text


# load-unihan -----------------------------------------------------------------


def test_unihan_missing_file_exits_with_error(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")

    assert run_expecting_exit(["load-unihan", str(tmp_path / "nope.zip")]) == 1
    assert "nope.zip" in caplog.text


def test_unihan_zip_without_version_headers_is_rejected(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    path = make_unihan_zip(tmp_path / "Unihan.zip", version=False)

    assert run_expecting_exit(["load-unihan", str(path)]) == 1
    assert "버전" in caplog.text


def test_unihan_file_that_is_not_a_zip_exits_with_error(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    path = tmp_path / "Unihan.zip"
    path.write_bytes(b"not a zip")

    assert run_expecting_exit(["load-unihan", str(path)]) == 1
    assert "Unihan을 읽지 못했습니다" in caplog.text


def test_unihan_malformed_readings_line_exits_with_line_number(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    path = make_unihan_zip(tmp_path / "Unihan.zip", readings="U+5730\tkHangul\ta:N\n")

    assert run_expecting_exit(["load-unihan", str(path)]) == 1
    assert "Unihan_Readings.txt 8번째 줄" in caplog.text


def test_unihan_database_errors_do_not_leak_connection_string(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://app:pa%zzword@localhost/yomuko")

    assert run_expecting_exit(["load-unihan", str(make_unihan_zip(tmp_path / "u.zip"))]) == 1
    assert "pa%zzword" not in caplog.text
    assert "DB" in caplog.text
