from yomuko_worker.analysis.tokenize import utf16_offsets


def test_ascii_and_bmp_text_maps_to_itself() -> None:
    assert list(utf16_offsets("abcあい")) == [0, 1, 2, 3, 4, 5]


def test_supplementary_plane_characters_count_two_units() -> None:
    # 코드 포인트:      a  😀  b  𠮟  c
    assert list(utf16_offsets("a😀b𠮟c")) == [0, 1, 3, 4, 6, 7]


def test_empty_text_has_a_single_zero_entry() -> None:
    assert list(utf16_offsets("")) == [0]


def test_table_covers_end_of_text_for_exclusive_end_offsets() -> None:
    text = "😀😀"

    table = utf16_offsets(text)

    assert len(table) == len(text) + 1
    assert table[len(text)] == len(text.encode("utf-16-le")) // 2


def test_long_astral_text_is_converted_in_linear_time() -> None:
    text = "😀" * 20_000

    table = utf16_offsets(text)

    assert table[20_000] == 40_000
    assert all(table[i] == 2 * i for i in (0, 1, 9_999, 20_000))


def test_lone_surrogate_counts_as_one_unit() -> None:
    assert list(utf16_offsets("a\ud800b")) == [0, 1, 2, 3]
