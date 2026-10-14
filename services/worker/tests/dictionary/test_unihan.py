from pathlib import Path
from zipfile import BadZipFile, ZipFile

import pytest

from tests.dictionary.unihan_zip import (
    SAMPLE_CHARS,
    SAMPLE_DIRECT,
    SAMPLE_VIA_VARIANT,
    VERSION,
    make_unihan_zip,
)
from yomuko_worker.dictionary.unihan import HanjaReading, parse_hangul, read_unihan


def hangul(*lines: str) -> list[tuple[str, tuple[str, ...]]]:
    return list(parse_hangul(lines))


def rows(
    tmp_path: Path, readings: str = "", variants: str = ""
) -> dict[str, tuple[tuple[str, ...], str | None]]:
    """글자 → (한글 읽기, 읽기를 빌려 온 이형자 필드)."""
    path = make_unihan_zip(tmp_path / "Unihan.zip", readings, variants)
    with read_unihan(path) as (_, entries):
        return {row.char: (row.ko, row.variant_field) for row in entries}


# kHangul 한 줄 파싱 -----------------------------------------------------------


def test_parses_values_with_source_codes() -> None:
    assert hangul("U+349A\tkHangul\t온:N 은:N") == [("㒚", ("온", "은"))]


def test_parses_single_value() -> None:
    assert hangul("U+5730\tkHangul\t지:0E") == [("地", ("지",))]


def test_accepts_bare_syllables_without_source_codes() -> None:
    assert hangul("U+5730\tkHangul\t지 시:1") == [("地", ("지", "시"))]


def test_removes_duplicate_syllables_keeping_first_occurrence_order() -> None:
    assert hangul("U+5730\tkHangul\t지:0 시:1 지:N") == [("地", ("지", "시"))]


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("부:0N 불:0E", ("불", "부")),  # 不: 가나다순으로 앞선 부보다 표준 음 불이 먼저
        ("배:0N 북:0E", ("북", "배")),  # 北
        ("항:0N 행:0E", ("행", "항")),  # 行
        ("운:N 원:0E", ("원", "운")),  # 員: 출처 코드가 E 하나뿐인 경우도 있다
        ("지:0E 시:N", ("지", "시")),  # 이미 앞에 있으면 그대로
        ("가:0 나:0E 다:1", ("나", "가", "다")),  # E가 아닌 토큰끼리는 원래 순서를 지킨다
    ],
)
def test_standard_reading_marked_with_e_comes_first(value: str, expected: tuple[str, ...]) -> None:
    ((_, ko),) = hangul(f"U+4E0D\tkHangul\t{value}")

    assert ko == expected


@pytest.mark.parametrize("code", ["0E", "E", "1E", "0EN"])
def test_any_source_code_containing_e_counts_as_standard(code: str) -> None:
    ((_, ko),) = hangul(f"U+4E0D\tkHangul\t가:N 나:{code}")

    assert ko == ("나", "가")


def test_bare_syllable_does_not_outrank_a_standard_reading() -> None:
    ((_, ko),) = hangul("U+4E0D\tkHangul\t가 나:0E")

    assert ko == ("나", "가")


def test_all_standard_readings_keep_their_relative_order() -> None:
    ((_, ko),) = hangul("U+4E0D\tkHangul\t가:N 다:0E 나:1E 라:0")

    assert ko == ("다", "나", "가", "라")


def test_duplicate_syllable_keeps_the_standard_position() -> None:
    ((_, ko),) = hangul("U+5730\tkHangul\t시:1 지:0 시:0E")

    assert ko == ("시", "지")


def test_supplementary_plane_character_is_a_single_code_point() -> None:
    ((char, ko),) = hangul("U+200D7\tkHangul\t곡:N")
    assert char == "\U000200d7"
    assert len(char) == 1
    assert ko == ("곡",)


def test_skips_comments_blank_lines_and_other_fields() -> None:
    result = hangul(
        "# Unihan_Readings.txt",
        "",
        "U+5730\tkMandarin\tdì",
        "U+5730\tkKorean\tCI",
        "U+5730\tkHangul\t지:0E",
        "U+5730\tkDefinition\tearth",
    )

    assert result == [("地", ("지",))]


def test_accepts_crlf_line_endings() -> None:
    assert hangul("U+5730\tkHangul\t지:0E\r\n") == [("地", ("지",))]


@pytest.mark.parametrize(
    "bad_line",
    [
        "U+5730\tkHangul",  # 탭이 하나뿐
        "U+5730\tkHangul\t지:0E\t여분",  # 탭이 셋
        "U+5730\tkMandarin",  # 다른 필드도 줄 모양은 검사한다
        "5730\tkHangul\t지:0E",  # U+ 접두사 없음
        "U+57\tkHangul\t지:0E",  # 자리수 부족
        "U+5730 \tkHangul\t지:0E",  # 코드 포인트에 공백
        "U+110000\tkHangul\t지:0E",  # 유니코드 범위 밖
        "U+D800\tkHangul\t지:0E",  # 대리 코드 포인트
        "U+5730\tkHangul\t",  # 값 없음
        "U+5730\tkHangul\ta:N",  # 한글 음절이 아님
        "U+5730\tkHangul\t지: 시:N",  # 토큰 사이 공백이 둘
        "U+5730\tkHangul\t지:0E ",  # 끝 공백
        "U+5730\tkHangul\t지:",  # 출처 코드가 비어 있음
        "U+5730\tkHangul\t:N",  # 음절이 비어 있음
        "U+5730\tkHangul\t지:0E:1",  # 콜론이 둘
    ],
)
def test_malformed_line_raises_with_line_number(bad_line: str) -> None:
    with pytest.raises(ValueError, match="3번째 줄"):
        hangul("# header", "", bad_line)


def test_duplicate_character_raises_with_line_number() -> None:
    with pytest.raises(ValueError, match="3번째 줄"):
        hangul("U+5730\tkHangul\t지:0E", "# comment", "U+5730\tkHangul\t디:N")


def test_error_message_names_the_source_file() -> None:
    with pytest.raises(ValueError, match=r"Unihan_Readings\.txt"):
        list(parse_hangul(["oops"], source="Unihan_Readings.txt"))


# zip 읽기: 버전 · 직접 읽기 ------------------------------------------------------


def test_reads_version_from_header_comments(tmp_path: Path) -> None:
    with read_unihan(make_unihan_zip(tmp_path / "Unihan.zip")) as (meta, _):
        assert meta.version == VERSION


def test_version_is_none_without_unicode_version_header(tmp_path: Path) -> None:
    with read_unihan(make_unihan_zip(tmp_path / "Unihan.zip", version=False)) as (meta, _):
        assert meta.version is None


def test_version_is_none_without_date_header(tmp_path: Path) -> None:
    raw = "# Unihan_Readings.txt\n# Unicode Version 99.0.0\n#\nU+5730\tkHangul\t지:0E\n"
    with read_unihan(make_unihan_zip(tmp_path / "Unihan.zip", raw_readings=raw)) as (meta, _):
        assert meta.version is None


def test_yields_direct_readings_in_file_order(tmp_path: Path) -> None:
    with read_unihan(make_unihan_zip(tmp_path / "Unihan.zip", variants="")) as (_, entries):
        result = list(entries)

    assert [row.char for row in result] == SAMPLE_DIRECT
    assert result[0] == HanjaReading("㒚", ("온", "은"))
    assert all(row.variant_field is None for row in result)


def test_missing_zip_member_raises_value_error(tmp_path: Path) -> None:
    path = tmp_path / "Unihan.zip"
    with ZipFile(path, "w") as archive:
        archive.writestr("Unihan_Readings.txt", "# Unicode Version 1.0\n")

    with pytest.raises(ValueError, match=r"Unihan_Variants\.txt"), read_unihan(path):
        pass


def test_file_that_is_not_a_zip_raises_bad_zip_file(tmp_path: Path) -> None:
    path = tmp_path / "Unihan.zip"
    path.write_bytes(b"not a zip")

    with pytest.raises(BadZipFile), read_unihan(path):
        pass


def test_malformed_readings_line_raises_before_any_row(tmp_path: Path) -> None:
    path = make_unihan_zip(tmp_path / "Unihan.zip", readings="U+5730\tkHangul\n")

    with pytest.raises(ValueError, match=r"Unihan_Readings\.txt"), read_unihan(path):
        pass


# 이형자 대체 -----------------------------------------------------------------


def test_sample_yields_direct_rows_then_variant_rows(tmp_path: Path) -> None:
    with read_unihan(make_unihan_zip(tmp_path / "Unihan.zip")) as (_, entries):
        result = list(entries)

    assert [row.char for row in result] == SAMPLE_CHARS
    by_char = {row.char: row for row in result}
    assert by_char["区"] == HanjaReading("区", ("구",), "kJapaneseOldVariant")  # 区 ← 區
    assert by_char["発"].ko == ("발",)  # 発 ← 發
    assert by_char["経"].ko == ("경",)  # 経 ← 經
    assert [row.char for row in result if row.variant_field] == SAMPLE_VIA_VARIANT


def test_character_with_its_own_reading_never_borrows(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+56FD\tkHangul\t국:N\nU+570B\tkHangul\t국:0E 괵:N\n",
        variants="U+56FD\tkJapaneseOldVariant\tU+570B\n",
    )

    assert result == {"国": (("국",), None), "國": (("국", "괵"), None)}


def test_first_field_in_priority_order_wins(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+4E00\tkHangul\t일:0E\nU+4E8C\tkHangul\t이:0E\nU+4E09\tkHangul\t삼:0E\n",
        variants=(
            "U+5000\tkSemanticVariant\tU+4E09\n"
            "U+5000\tkTraditionalVariant\tU+4E8C\n"
            "U+5000\tkJapaneseOldVariant\tU+4E00\n"
        ),
    )

    assert result["倀"] == (("일",), "kJapaneseOldVariant")


@pytest.mark.parametrize(
    "field",
    ["kJapaneseOldVariant", "kTraditionalVariant", "kZVariant", "kSemanticVariant"],
)
def test_each_fallback_field_supplies_a_reading(tmp_path: Path, field: str) -> None:
    result = rows(
        tmp_path,
        readings="U+4E8C\tkHangul\t이:0E\n",
        variants=f"U+5000\t{field}\tU+4E8C\n",
    )

    assert result["倀"] == (("이",), field)


def test_falls_through_to_next_field_when_variant_has_no_reading(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+4E8C\tkHangul\t이:0E\n",
        variants=(
            "U+5000\tkJapaneseOldVariant\tU+6000\n"  # 6000에는 읽기가 없다
            "U+5000\tkTraditionalVariant\tU+4E8C\n"
        ),
    )

    assert result["倀"] == (("이",), "kTraditionalVariant")


def test_variant_row_inherits_standard_reading_order_of_its_target(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+4E0D\tkHangul\t부:0N 불:0E\n",
        variants="U+5000\tkJapaneseOldVariant\tU+4E0D\n",
    )

    assert result["\u5000"] == (("불", "부"), "kJapaneseOldVariant")


@pytest.mark.parametrize("field", ["kJapaneseOldVariant", "kZVariant"])
def test_old_and_z_variants_merge_all_targets_in_order(tmp_path: Path, field: str) -> None:
    result = rows(
        tmp_path,
        readings="U+4E00\tkHangul\t가:0 나:1\nU+4E8C\tkHangul\t나:0 다:N\n",
        variants=f"U+5000\t{field}\tU+4E00 U+4E8C\n",
    )

    assert result["\u5000"] == (("가", "나", "다"), field)


@pytest.mark.parametrize("field", ["kTraditionalVariant", "kSemanticVariant"])
def test_targets_that_agree_on_readings_are_used_in_first_target_order(
    tmp_path: Path, field: str
) -> None:
    result = rows(
        tmp_path,
        readings="U+4E00\tkHangul\t가:0E 나:N\nU+4E8C\tkHangul\t나:0E 가:N\n",
        variants=f"U+5000\t{field}\tU+4E00 U+4E8C\n",
    )

    assert result["\u5000"] == (("가", "나"), field)


@pytest.mark.parametrize("field", ["kTraditionalVariant", "kSemanticVariant"])
@pytest.mark.parametrize(
    "readings",
    [
        "U+4E00\tkHangul\t가:0E\nU+4E8C\tkHangul\t나:0E\n",  # 전혀 다른 읽기
        "U+4E00\tkHangul\t가:0E 나:N\nU+4E8C\tkHangul\t나:0E\n",  # 한쪽이 다른 쪽의 부분집합
    ],
)
def test_targets_that_disagree_on_readings_are_skipped(
    tmp_path: Path, field: str, readings: str
) -> None:
    result = rows(tmp_path, readings, variants=f"U+5000\t{field}\tU+4E00 U+4E8C\n")

    assert "\u5000" not in result


def test_disagreeing_field_falls_through_to_the_next_field(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+4E00\tkHangul\t가:0E\nU+4E8C\tkHangul\t나:0E\nU+4E09\tkHangul\t다:0E\n",
        variants=(
            "U+5000\tkTraditionalVariant\tU+4E00 U+4E8C\n"
            "U+5000\tkZVariant\tU+4E09\n"
            "U+5001\tkTraditionalVariant\tU+4E00 U+4E8C\n"
            "U+5001\tkSemanticVariant\tU+4E09\n"
        ),
    )

    assert result["\u5000"] == (("다",), "kZVariant")
    assert result["\u5001"] == (("다",), "kSemanticVariant")


@pytest.mark.parametrize("field", ["kTraditionalVariant", "kSemanticVariant"])
def test_targets_without_a_reading_do_not_count_as_disagreement(tmp_path: Path, field: str) -> None:
    result = rows(
        tmp_path,
        readings="U+4E00\tkHangul\t가:0E\n",
        variants=f"U+5000\t{field}\tU+4E00 U+6000\n",  # 6000에는 읽기가 없다
    )

    assert result["\u5000"] == (("가",), field)


def test_ignores_self_reference_and_source_suffix(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+4E8C\tkHangul\t이:0E\n",
        variants=(
            "U+5000\tkTraditionalVariant\tU+5000 U+4E8C\n"
            "U+5001\tkSemanticVariant\tU+4E8C<kMatthews,kMeyerWempe\n"
        ),
    )

    assert result["倀"][0] == ("이",)
    assert result["倁"][0] == ("이",)


def test_ignores_variant_fields_that_are_not_japanese_fallbacks(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+4E8C\tkHangul\t이:0E\n",
        variants=(
            "U+5000\tkSimplifiedVariant\tU+4E8C\n"
            "U+5001\tkSpoofingVariant\tU+4E8C\n"
            "U+5002\tkSpecializedSemanticVariant\tU+4E8C\n"
            "U+5003\tkJapaneseNewVariant\tU+4E8C\n"
        ),
    )

    assert set(result) == {"二"}


def test_follows_only_one_hop(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+4E8C\tkHangul\t이:0E\n",
        variants=(
            "U+5000\tkJapaneseOldVariant\tU+5001\n"  # 5001에는 읽기가 없다
            "U+5001\tkJapaneseOldVariant\tU+4E8C\n"
        ),
    )

    assert "倀" not in result
    assert result["倁"] == (("이",), "kJapaneseOldVariant")


def test_variant_rows_are_ordered_by_file_position(tmp_path: Path) -> None:
    result = rows(
        tmp_path,
        readings="U+4E8C\tkHangul\t이:0E\n",
        variants=(
            "U+5002\tkTraditionalVariant\tU+4E8C\n"
            "U+5001\tkTraditionalVariant\tU+4E8C\n"
            "U+5002\tkSemanticVariant\tU+4E8C\n"
        ),
    )

    assert list(result) == ["二", "倂", "倁"]


@pytest.mark.parametrize(
    "bad_variants",
    [
        "U+5000\tkTraditionalVariant\n",  # 탭 부족
        "U+5000\tkSimplifiedVariant\n",  # 쓰지 않는 필드도 줄 모양은 검사한다
        "5000\tkTraditionalVariant\tU+4E8C\n",  # 키가 U+ 형식이 아님
        "U+5000\tkTraditionalVariant\t4E8C\n",  # 값이 U+ 형식이 아님
        "U+5000\tkTraditionalVariant\tU+4E8C  U+4E8C\n",  # 토큰 사이 공백이 둘
        "U+5000\tkTraditionalVariant\tU+4E8C<\n",  # 출처가 비어 있음
        "U+5000\tkTraditionalVariant\tU+110000\n",  # 유니코드 범위 밖
    ],
)
def test_malformed_variants_line_raises_with_line_number(tmp_path: Path, bad_variants: str) -> None:
    path = make_unihan_zip(
        tmp_path / "Unihan.zip", readings="U+4E8C\tkHangul\t이:0E\n", variants=bad_variants
    )

    with (
        pytest.raises(ValueError, match=r"Unihan_Variants\.txt 8번째 줄"),
        read_unihan(path) as (_, entries),
    ):
        list(entries)
