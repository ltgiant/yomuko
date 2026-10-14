"""Sudachi 토큰화 골든 테스트.

문장은 모두 이 테스트를 위해 직접 쓴 합성 문장이다. 오프셋은 항상 텍스트를 UTF-16으로
인코딩해 잘라 확인한다(브라우저의 `text.slice(start, end)`와 같은 방식).
"""

import dataclasses
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise

import pytest

from tests.analysis.helpers import utf16_slice
from yomuko_worker.analysis import tokenize as tokenize_module
from yomuko_worker.analysis.tokenize import MAX_TEXT_LENGTH, Part, Token, tokenize

PLAIN = "子どもたちが公園で遊んでいます。"
LOANWORD = "新しいコンピューターを買いました。"
NUMBERS = "３月１０日、東京の気温が３５.５度になりました！"
EMOJI = "😀今日は雨です。"
SUPPLEMENTARY_KANJI = "先生に𠮟られた。"
COMPOUND = "国際協力機構の理事長が会談しました。"
QUOTE = "「今日は雨です。」と先生が言いました。"
MIXED_WHITESPACE = "今日は\n雨です。\u3000明日は\t晴れ。\r\n"

ALL_TEXTS = [PLAIN, LOANWORD, NUMBERS, EMOJI, SUPPLEMENTARY_KANJI, COMPOUND, QUOTE]


def rows(tokens: list[Token]) -> list[tuple[str, str, str]]:
    return [(t.surface, t.lemma, t.reading) for t in tokens]


@pytest.mark.parametrize("text", [*ALL_TEXTS, MIXED_WHITESPACE])
def test_offsets_slice_back_to_surface(text: str) -> None:
    tokens = tokenize(text)

    assert tokens
    for token in tokens:
        assert utf16_slice(text, token.start, token.end) == token.surface
    assert [t.start for t in tokens] == sorted(t.start for t in tokens)
    assert all(a.end <= b.start for a, b in pairwise(tokens))


def test_plain_sentence_golden() -> None:
    tokens = tokenize(PLAIN)

    assert rows(tokens) == [
        ("子どもたち", "子どもたち", "こどもたち"),
        ("が", "が", "が"),
        ("公園", "公園", "こうえん"),
        ("で", "で", "で"),
        ("遊ん", "遊ぶ", "あそん"),
        ("で", "で", "で"),
        ("い", "いる", "い"),
        ("ます", "ます", "ます"),
        ("。", "。", "。"),
    ]
    assert [(t.start, t.end) for t in tokens] == [
        (0, 5),
        (5, 6),
        (6, 8),
        (8, 9),
        (9, 11),
        (11, 12),
        (12, 13),
        (13, 15),
        (15, 16),
    ]
    assert [t.i for t in tokens] == list(range(9))


def test_pos_drops_only_trailing_placeholders() -> None:
    by_surface = {t.surface: t for t in tokenize(PLAIN)}

    assert by_surface["公園"].pos == ("名詞", "普通名詞", "一般")
    assert by_surface["が"].pos == ("助詞", "格助詞")
    assert by_surface["。"].pos == ("補助記号", "句点")
    # 가운데의 '*'는 자리를 지키고, 끝에 활용 정보가 있으면 그대로 둔다
    assert by_surface["遊ん"].pos == ("動詞", "一般", "*", "*", "五段-バ行", "連用形-撥音便")
    assert by_surface["ます"].pos == ("助動詞", "*", "*", "*", "助動詞-マス", "終止形-一般")


def test_katakana_loanword_keeps_katakana_reading() -> None:
    tokens = {t.surface: t for t in tokenize(LOANWORD)}

    assert tokens["コンピューター"].reading == "コンピューター"
    assert tokens["コンピューター"].lemma == "コンピューター"
    assert tokens["新しい"].reading == "あたらしい"
    assert tokens["買い"].lemma == "買う"
    assert tokens["買い"].reading == "かい"


def test_halfwidth_katakana_surface_keeps_katakana_reading() -> None:
    tokens = tokenize("ｱｲｳ")

    assert [t.reading for t in tokens] == ["アイウ"]


def test_numbers_and_fullwidth_symbols_keep_original_offsets() -> None:
    tokens = tokenize(NUMBERS)

    assert [t.surface for t in tokens] == [
        "３",
        "月",
        "１０",
        "日",
        "、",
        "東京",
        "の",
        "気温",
        "が",
        "３５.５",
        "度",
        "に",
        "なり",
        "まし",
        "た",
        "！",
    ]
    by_surface = {t.surface: t for t in tokens}
    # lemma는 Sudachi의 사전형(정규화된 형태)이고, 표층형과 오프셋은 원문 그대로다
    assert by_surface["３"].lemma == "3"
    assert by_surface["！"].lemma == "!"
    assert (by_surface["３５.５"].start, by_surface["３５.５"].end) == (12, 16)
    assert (tokens[-1].start, tokens[-1].end) == (23, 24)


def test_emoji_shifts_offsets_by_surrogate_pair() -> None:
    tokens = tokenize(EMOJI)

    assert [t.surface for t in tokens] == ["😀", "今日", "は", "雨", "です", "。"]
    assert [(t.start, t.end) for t in tokens] == [(0, 2), (2, 4), (4, 5), (5, 6), (6, 8), (8, 9)]


def test_supplementary_plane_kanji_spans_two_units() -> None:
    tokens = tokenize(SUPPLEMENTARY_KANJI)

    by_surface = {t.surface: t for t in tokens}
    assert (by_surface["𠮟"].start, by_surface["𠮟"].end) == (3, 5)
    assert (by_surface["られ"].start, by_surface["られ"].end) == (5, 7)
    assert (tokens[-1].start, tokens[-1].end) == (8, 9)


def test_kanji_compound_gets_mode_a_parts() -> None:
    tokens = {t.surface: t for t in tokenize(COMPOUND)}

    assert tokens["国際協力機構"].parts == (
        Part(start=0, end=2, surface="国際", lemma="国際", reading="こくさい"),
        Part(start=2, end=4, surface="協力", lemma="協力", reading="きょうりょく"),
        Part(start=4, end=6, surface="機構", lemma="機構", reading="きこう"),
    )
    assert [p.surface for p in tokens["理事長"].parts] == ["理事", "長"]
    assert [(p.start, p.end) for p in tokens["理事長"].parts] == [(7, 9), (9, 10)]


def test_tokens_without_further_split_have_no_parts() -> None:
    tokens = {t.surface: t for t in tokenize(COMPOUND + PLAIN)}

    assert tokens["会談"].parts == ()  # A 단위로 더 나뉘지 않는 한자어
    assert tokens["子どもたち"].parts == ()  # A 단위로는 나뉘지만 한자 복합어가 아니다
    assert tokens["の"].parts == ()


def test_parts_use_utf16_offsets_too() -> None:
    text = "😀国際協力機構"
    token = tokenize(text)[1]

    assert token.surface == "国際協力機構"
    assert [(p.start, p.end) for p in token.parts] == [(2, 4), (4, 6), (6, 8)]
    for part in token.parts:
        assert utf16_slice(text, part.start, part.end) == part.surface


def test_whitespace_only_tokens_are_dropped_but_offsets_stay_exact() -> None:
    tokens = tokenize(MIXED_WHITESPACE)

    assert [t.surface for t in tokens] == [
        "今日",
        "は",
        "雨",
        "です",
        "。",
        "明日",
        "は",
        "晴れ",
        "。",
    ]
    assert [t.i for t in tokens] == list(range(9))
    assert (tokens[2].start, tokens[2].end) == (4, 5)  # '雨'은 개행 뒤라서 4
    assert (tokens[5].start, tokens[5].end) == (9, 11)  # '明日'은 전각 공백 뒤


def test_invisible_format_characters_are_dropped() -> None:
    tokens = tokenize("今日\u200bは\ufeff雨")

    assert [t.surface for t in tokens] == ["今日", "は", "雨"]
    assert [(t.start, t.end) for t in tokens] == [(0, 2), (3, 4), (5, 6)]


def test_ellipsis_is_one_token_even_though_sudachi_expands_it() -> None:
    text = "ICCの裁判官などをした…次へ"

    tokens = tokenize(text)

    ellipsis = next(t for t in tokens if t.surface == "…")
    assert (ellipsis.start, ellipsis.end) == (12, 13)
    assert all(t.surface for t in tokens)
    assert "".join(t.surface for t in tokens) == text
    assert [t.i for t in tokens] == list(range(len(tokens)))


def test_invisible_characters_do_not_glue_to_punctuation() -> None:
    text = "終わり。\u200b次です。"

    tokens = tokenize(text)

    assert [t.surface for t in tokens] == ["終わり", "。", "次", "です", "。"]
    assert (tokens[1].start, tokens[1].end) == (3, 4)


@pytest.mark.parametrize("text", ["", " ", "\n\n", "\u3000\t\r\n"])
def test_empty_or_blank_text_yields_no_tokens(text: str) -> None:
    assert tokenize(text) == []


def test_symbol_placeholder_reading_is_replaced_by_surface() -> None:
    tokens = {t.surface: t for t in tokenize("雨/晴れ")}

    # Sudachi는 기호의 읽기에 자리표시자 'キゴウ'를 넣는다. 낱말인 척하지 않게 표층형으로 둔다
    assert tokens["/"].reading == "/"


def test_lone_surrogate_is_replaced_without_shifting_offsets() -> None:
    tokens = tokenize("あ\ud800い")

    assert "".join(t.surface for t in tokens) == "あ\ufffdい"
    assert tokens[-1].end == 3  # JS에서도 짝 없는 서로게이트는 1유닛이다


def test_tokens_are_frozen() -> None:
    token = tokenize(COMPOUND)[0]

    with pytest.raises(dataclasses.FrozenInstanceError):
        token.start = 1  # type: ignore[misc]
    assert isinstance(token.pos, tuple)
    assert isinstance(token.parts, tuple)


class TestLimits:
    def test_text_over_limit_is_rejected(self) -> None:
        with pytest.raises(ValueError, match="20,000"):
            tokenize("あ" * (MAX_TEXT_LENGTH + 1))

    def test_text_at_limit_is_covered_without_gaps(self) -> None:
        # 일본어 2만 자는 UTF-8로 약 6만 바이트라서 Sudachi 입력 한도(49,149바이트)를 넘는다
        text = "今日は雨です。" * 2857 + "あ"
        assert len(text) == MAX_TEXT_LENGTH

        tokens = tokenize(text)

        assert "".join(t.surface for t in tokens) == text
        assert tokens[-1].end == MAX_TEXT_LENGTH
        assert [t.i for t in tokens] == list(range(len(tokens)))

    def test_chunked_result_equals_single_pass(self, monkeypatch: pytest.MonkeyPatch) -> None:
        text = (PLAIN + "\n" + QUOTE + COMPOUND) * 4
        expected = tokenize(text)

        monkeypatch.setattr(tokenize_module, "_MAX_CHUNK_BYTES", 120)

        assert tokenize(text) == expected

    def test_text_without_any_break_is_hard_split(self) -> None:
        text = "今日は雨です、" * 2850  # 구분 지점이 없는 5.9만 바이트

        tokens = tokenize(text)

        assert "".join(t.surface for t in tokens) == text
        assert all(a.end == b.start for a, b in pairwise(tokens))

    def test_short_lines_before_and_after_an_unbreakable_run_are_kept(self) -> None:
        text = "短い文です。\n" + "今日は雨です、" * 2850 + "\n最後の文です。"

        tokens = tokenize(text)

        assert "".join(t.surface for t in tokens) == text.replace("\n", "")
        assert tokens[0].surface == "短い"
        assert tokens[-1].end == len(text)

    def test_chunk_offsets_account_for_surrogate_pairs(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        text = "😀今日は雨です。\n𠮟られた。\n" * 3
        monkeypatch.setattr(tokenize_module, "_MAX_CHUNK_BYTES", 40)

        for token in tokenize(text):
            assert utf16_slice(text, token.start, token.end) == token.surface


class TestReadingConversion:
    @pytest.mark.parametrize(
        ("reading", "expected"),
        [
            ("アメ", "あめ"),
            ("ガッコウ", "がっこう"),
            ("キョウリョク", "きょうりょく"),
            ("ヴァイオリン", "ゔぁいおりん"),
            ("トキドキ", "ときどき"),
            ("ヒトビトー", "ひとびとー"),
            ("ヽヾ", "ゝゞ"),
            ("abc。", "abc。"),
        ],
    )
    def test_to_hiragana(self, reading: str, expected: str) -> None:
        assert tokenize_module._to_hiragana(reading) == expected

    @pytest.mark.parametrize(
        ("surface", "expected"),
        [
            ("コンピューター", True),
            ("ノーベル・ラボ", True),
            ("ｱｲｳ", True),
            ("デジタル化", False),
            ("あめ", False),
            ("雨", False),
            ("ABC", False),
        ],
    )
    def test_katakana_surface_detection(self, surface: str, expected: bool) -> None:
        assert tokenize_module._is_katakana(surface) is expected


class TestThreadSafety:
    def test_concurrent_calls_return_the_same_tokens(self) -> None:
        texts = [PLAIN, LOANWORD, NUMBERS, EMOJI, COMPOUND, QUOTE, MIXED_WHITESPACE]
        expected = {text: tokenize(text * 5) for text in texts}

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda text: (text, tokenize(text * 5)), texts * 25))

        assert len(results) == 175
        assert all(tokens == expected[text] for text, tokens in results)

    def test_each_thread_gets_its_own_tokenizer_over_one_dictionary(self) -> None:
        seen: list[object] = []
        dictionaries: list[object] = []

        def grab() -> None:
            seen.append(tokenize_module._tokenizer())
            dictionaries.append(tokenize_module._shared_dictionary())

        threads = [threading.Thread(target=grab) for _ in range(4)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert len({id(t) for t in seen}) == 4
        assert len({id(d) for d in dictionaries}) == 1
        assert tokenize_module._tokenizer() is tokenize_module._tokenizer()

    def test_dictionary_is_loaded_once_under_contention(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        real = tokenize_module._shared_dictionary()
        calls: list[int] = []

        def slow_load() -> object:
            calls.append(1)
            time.sleep(0.05)  # 다른 스레드가 끼어들 틈을 준다
            return real

        monkeypatch.setattr(tokenize_module, "_dictionary", None)
        monkeypatch.setattr(tokenize_module, "_load_dictionary", slow_load)

        with ThreadPoolExecutor(max_workers=8) as pool:
            loaded = list(pool.map(lambda _: tokenize_module._shared_dictionary(), range(16)))

        assert len(calls) == 1
        assert all(d is real for d in loaded)

    def test_warm_up_prepares_the_dictionary(self) -> None:
        tokenize_module.warm_up()

        assert tokenize_module._shared_dictionary() is tokenize_module._shared_dictionary()
