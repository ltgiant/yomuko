"""Unihan.zip 합성 샘플. 실제 파일을 복사하지 않고 테스트용으로 몇 줄만 만든다.

글자는 실제 코드 포인트를 쓰지만 읽기 값과 보충 평면 글자(U+200D7)의 값은 임의로 붙였다.
"""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

READINGS_NAME = "Unihan_Readings.txt"
VARIANTS_NAME = "Unihan_Variants.txt"
VERSION = "Unicode 99.0.0 (2099-01-01)"


def header(name: str, *, version: bool = True) -> str:
    lines = [f"# {name}", "# Date: 2099-01-01 00:00:00 GMT [KL]"]
    if version:
        lines.append("# Unicode Version 99.0.0")
    lines += ["#", "# 테스트용 합성 데이터입니다.", "#", ""]
    return "\n".join(lines) + "\n"


# 區(U+5340)·發(U+767C)·經(U+7D93)에는 읽기가 있고 일본 신자체 区·発·経에는 없다
READINGS = "\n".join(
    [
        "U+349A\tkHangul\t온:N 은:N",
        "U+4E8C\tkMandarin\ter4",
        "U+4E8C\tkHangul\t이:0E",
        "U+5340\tkHangul\t구:0E",
        "U+5730\tkHangul\t지:0E",
        "U+5730\tkKorean\tCI",
        "U+56FD\tkHangul\t국:N",
        "U+767C\tkHangul\t발:0E",
        "U+7D93\tkHangul\t경:0E",
        "U+200D7\tkHangul\t곡:N",
        "",
    ]
)

VARIANTS = "\n".join(
    [
        "U+3400\tkSemanticVariant\tU+4E18",
        "U+533A\tkJapaneseOldVariant\tU+5340",
        "U+533A\tkSimplifiedVariant\tU+533A",
        "U+533A\tkTraditionalVariant\tU+533A U+5340",
        "U+56FD\tkJapaneseOldVariant\tU+570B",
        "U+767A\tkJapaneseOldVariant\tU+767C",
        "U+7D4C\tkJapaneseOldVariant\tU+7D93",
        "",
    ]
)

# READINGS와 VARIANTS가 만들어 내는 글자 (읽기 직접 보유 → 이형자 경유 순)
SAMPLE_DIRECT = ["㒚", "二", "區", "地", "国", "發", "經", "\U000200d7"]
SAMPLE_VIA_VARIANT = ["区", "発", "経"]
SAMPLE_CHARS = SAMPLE_DIRECT + SAMPLE_VIA_VARIANT


def make_unihan_zip(
    path: Path,
    readings: str = READINGS,
    variants: str = VARIANTS,
    *,
    version: bool = True,
    raw_readings: str | None = None,
) -> Path:
    """머리말을 붙인 두 파일을 담은 zip을 만든다. raw_readings는 머리말 없이 그대로 쓴다."""
    with ZipFile(path, "w", ZIP_DEFLATED) as archive:
        body = raw_readings or header(READINGS_NAME, version=version) + readings
        archive.writestr(READINGS_NAME, body)
        archive.writestr(VARIANTS_NAME, header(VARIANTS_NAME, version=version) + variants)
    return path
