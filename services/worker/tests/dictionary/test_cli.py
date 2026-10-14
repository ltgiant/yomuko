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
    assert "롤백" not in caplog.text


def test_unihan_malformed_readings_line_exits_with_line_number(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    path = make_unihan_zip(tmp_path / "Unihan.zip", readings="U+5730\tkHangul\ta:N\n")

    assert run_expecting_exit(["load-unihan", str(path)]) == 1
    assert "Unihan_Readings.txt 8번째 줄" in caplog.text
    assert "롤백" not in caplog.text


def test_unihan_database_errors_do_not_leak_connection_string(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://app:pa%zzword@localhost/yomuko")

    assert run_expecting_exit(["load-unihan", str(make_unihan_zip(tmp_path / "u.zip"))]) == 1
    assert "pa%zzword" not in caplog.text
    assert "DB" in caplog.text


def patch_zip_members(
    path: Path, *, compression: int | None = None, flags: int | None = None
) -> Path:
    """로컬 헤더와 중앙 디렉터리의 압축 방식·플래그 필드를 덮어쓴다 (지원하지 않는 zip 흉내)."""
    data = bytearray(path.read_bytes())
    # (서명, 플래그 오프셋, 압축 방식 오프셋)
    for signature, flags_at, compression_at in ((b"PK\x03\x04", 6, 8), (b"PK\x01\x02", 8, 10)):
        start = data.find(signature)
        while start != -1:
            if flags is not None:
                data[start + flags_at : start + flags_at + 2] = flags.to_bytes(2, "little")
            if compression is not None:
                data[start + compression_at : start + compression_at + 2] = compression.to_bytes(
                    2, "little"
                )
            start = data.find(signature, start + 4)
    path.write_bytes(data)
    return path


@pytest.mark.parametrize(
    ("patch", "reason"),
    [
        ({"compression": 99}, "compression"),  # 지원하지 않는 압축 방식: NotImplementedError
        ({"flags": 0x1}, "encrypted"),  # 암호화된 멤버: RuntimeError
    ],
)
def test_unihan_unsupported_zip_member_exits_with_error(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    tmp_path: Path,
    patch: dict[str, int],
    reason: str,
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    path = patch_zip_members(make_unihan_zip(tmp_path / "Unihan.zip"), **patch)

    assert run_expecting_exit(["load-unihan", str(path)]) == 1
    assert "Unihan을 읽지 못했습니다" in caplog.text
    assert reason in caplog.text
    assert "롤백" not in caplog.text


def test_unihan_malformed_variants_line_is_reported_before_connecting(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    path = make_unihan_zip(tmp_path / "Unihan.zip", variants="U+533A\tkJapaneseOldVariant\tbad\n")

    assert run_expecting_exit(["load-unihan", str(path)]) == 1
    assert "Unihan_Variants.txt 8번째 줄" in caplog.text
    assert "DB" not in caplog.text
    assert "롤백" not in caplog.text


def test_unihan_zip_without_any_reading_is_rejected_before_connecting(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    path = make_unihan_zip(tmp_path / "Unihan.zip", readings="U+4E8C\tkMandarin\ter4\n")

    assert run_expecting_exit(["load-unihan", str(path)]) == 1
    assert "읽기가 하나도 없습니다" in caplog.text
    assert "DB" not in caplog.text
