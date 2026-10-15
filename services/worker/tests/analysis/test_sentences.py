"""문장 분할 테스트. 문장 텍스트는 UTF-16 오프셋으로 잘라 확인한다."""

from itertools import pairwise

import pytest

from tests.analysis.helpers import utf16_slice
from yomuko_worker.analysis.tokenize import MAX_TEXT_LENGTH, Sentence, split_sentences, tokenize


def sentence_texts(text: str) -> list[str]:
    return [utf16_slice(text, s.start, s.end) for s in split_sentences(text)]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        # 기본: 。！？ 뒤에서 자른다
        ("今日は雨です。明日は晴れます。", ["今日は雨です。", "明日は晴れます。"]),
        ("本当ですか？はい！そうです。", ["本当ですか？", "はい！", "そうです。"]),
        # 반각 ! ? 도 같다
        ("いいですか?はい!そうです。", ["いいですか?", "はい!", "そうです。"]),
        # 종결 기호가 이어지면 한 문장
        ("何！？本当？！ええ。。", ["何！？", "本当？！", "ええ。。"]),
        ("まさか?!うそ!!", ["まさか?!", "うそ!!"]),
        # 마지막에 종결 기호가 없어도 한 문장
        ("句点のない最後の文", ["句点のない最後の文"]),
        ("前の文。句点のない最後", ["前の文。", "句点のない最後"]),
    ],
)
def test_split_after_terminators(text: str, expected: list[str]) -> None:
    assert sentence_texts(text) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (
            "「今日は雨です。明日も雨です。」と先生が言いました。次の文です。",
            ["「今日は雨です。明日も雨です。」と先生が言いました。", "次の文です。"],
        ),
        ("『昔話。』という本を読んだ。", ["『昔話。』という本を読んだ。"]),
        (
            "雨が降った（午後3時。気象庁）。次です。",
            ["雨が降った（午後3時。気象庁）。", "次です。"],
        ),
        ("雨が降った(午後3時。気象庁)。次です。", ["雨が降った(午後3時。気象庁)。", "次です。"]),
        ("「彼は『行こう。』と言った。」次です。", ["「彼は『行こう。』と言った。」次です。"]),
        ("「本当？」「うん！」と答えた。", ["「本当？」「うん！」と答えた。"]),
    ],
)
def test_terminators_inside_brackets_do_not_split(text: str, expected: list[str]) -> None:
    assert sentence_texts(text) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("これは例です。）次です。", ["これは例です。）", "次です。"]),
        ("終わりました。」次です。", ["終わりました。」", "次です。"]),
        ("本当ですか？』はい。", ["本当ですか？』", "はい。"]),
        ("すごい！”と言った。", ["すごい！”", "と言った。"]),
        ("行こう。」』）次です。", ["行こう。」』）", "次です。"]),
    ],
)
def test_closing_brackets_after_terminator_stay_with_the_sentence(
    text: str, expected: list[str]
) -> None:
    assert sentence_texts(text) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("すごい！\ufe0f次です。", ["すごい！\ufe0f", "次です。"]),
        ("本当？\ufe0f\u20e3次です。", ["本当？\ufe0f\u20e3", "次です。"]),
        ("えっ！\ufe0f？次です。", ["えっ！\ufe0f？", "次です。"]),
    ],
)
def test_variation_selectors_after_a_terminator_stay_with_the_sentence(
    text: str, expected: list[str]
) -> None:
    assert sentence_texts(text) == expected


def test_token_with_variation_selector_stays_inside_its_sentence() -> None:
    text = "すごい！\ufe0f次です。"
    sentences = split_sentences(text)

    for token in tokenize(text):
        owners = [s for s in sentences if s.start <= token.start and token.end <= s.end]
        assert len(owners) == 1, token


def test_unmatched_closer_does_not_break_following_splits() -> None:
    assert sentence_texts("閉じだけ」です。次。") == ["閉じだけ」です。", "次。"]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("一行目\n二行目。三行目", ["一行目", "二行目。", "三行目"]),
        ("一行目\r\n二行目\r三行目", ["一行目", "二行目", "三行目"]),
        ("一行目。\n\n\n二行目。", ["一行目。", "二行目。"]),
        ("段落\u2029次の段落\u2028その次", ["段落", "次の段落", "その次"]),
    ],
)
def test_newlines_always_split(text: str, expected: list[str]) -> None:
    assert sentence_texts(text) == expected


def test_newline_resets_unclosed_bracket() -> None:
    assert sentence_texts("「閉じ忘れ。\n次の行。続き。") == ["「閉じ忘れ。", "次の行。", "続き。"]


def test_newline_inside_brackets_still_splits() -> None:
    assert sentence_texts("「一行目\n二行目」と言った。") == ["「一行目", "二行目」と言った。"]


def test_surrounding_whitespace_is_trimmed() -> None:
    text = "  今日は。\u3000 明日は。 \n "

    assert sentence_texts(text) == ["今日は。", "明日は。"]


@pytest.mark.parametrize("text", ["", " ", "\n\n", "\u3000\t\r\n"])
def test_blank_text_yields_no_sentences(text: str) -> None:
    assert split_sentences(text) == []


def test_ascii_marks_inside_words_do_not_split() -> None:
    text = "https://example.com/a?b=1 を開いて Yahoo!JAPAN を見た。"

    assert sentence_texts(text) == [text]


def test_sentences_are_numbered_and_ordered() -> None:
    text = "一つ目。二つ目！三つ目？"

    sentences = split_sentences(text)

    assert sentences == [
        Sentence(s=0, start=0, end=4),
        Sentence(s=1, start=4, end=8),
        Sentence(s=2, start=8, end=12),
    ]


def test_offsets_are_utf16_units() -> None:
    text = "😀です。𠮟られた。"

    assert split_sentences(text) == [Sentence(s=0, start=0, end=5), Sentence(s=1, start=5, end=11)]
    assert sentence_texts(text) == ["😀です。", "𠮟られた。"]


def test_no_empty_or_overlapping_sentences() -> None:
    text = "。。\n！？\n「。」\n" + "本文です。" * 3

    sentences = split_sentences(text)

    assert all(s.start < s.end for s in sentences)
    assert all(a.end <= b.start for a, b in pairwise(sentences))
    assert [s.s for s in sentences] == list(range(len(sentences)))


def test_every_token_falls_inside_one_sentence() -> None:
    text = (
        "「今日は雨です。」と先生が言いました。\n"
        "😀国際協力機構の理事長が会談しました！ええ？\n"
        "𠮟られた。"
    )

    sentences = split_sentences(text)

    for token in tokenize(text):
        owners = [s for s in sentences if s.start <= token.start and token.end <= s.end]
        assert len(owners) == 1, token


def test_text_over_limit_is_rejected() -> None:
    with pytest.raises(ValueError, match="20,000"):
        split_sentences("あ" * (MAX_TEXT_LENGTH + 1))


def test_text_at_limit_is_accepted() -> None:
    text = "今日は雨です。" * 2857 + "あ"

    sentences = split_sentences(text)

    assert len(sentences) == 2858
    assert sentences[-1].end == MAX_TEXT_LENGTH


def test_lone_surrogate_does_not_break_splitting() -> None:
    assert sentence_texts("あ\ud800い。う。") == ["あ\ud800い。", "う。"]
