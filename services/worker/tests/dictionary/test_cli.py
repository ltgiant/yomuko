from pathlib import Path

import pytest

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
