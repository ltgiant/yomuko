"""무작위 텍스트로 토큰·문장 계약을 확인하는 속성 테스트 (시드 고정)."""

import random
from itertools import pairwise

from tests.analysis.helpers import utf16_slice
from yomuko_worker.analysis.tokenize import split_sentences, tokenize

# 한자 복합어, 가타카나, 이모지, 보충 평면 한자, 괄호·문장 끝 기호, 공백까지 섞는다
ALPHABET = [
    *"今日は雨ですが国際協力機構理事長。！？!?「」『』（）()\n\r \t",
    *"😀𠮟ABCabc123１２３コンピューターカタカナ、…ー〜々",
    # NFKC로 길이가 달라지는 글자와 반각 가타카나(탁점 따로)
    *"㈱㍿㌔㎏ｶﾞﾊﾟ",
    # 전각 공백, ZWSP, ZWJ, BOM, 줄 구분자 U+2028/2029, 제어 문자(NUL, 0x1f, NEL),
    # 변이 선택자, 키캡 결합 기호, 짝 없는 서로게이트(앞·뒤)
    *(
        chr(code)
        for code in (
            0x3000,
            0x200B,
            0x200D,
            0xFEFF,
            0x2028,
            0x2029,
            0x00,
            0x1F,
            0x85,
            0xFE0F,
            0x20E3,
            0xD800,
            0xDC00,
        )
    ),
]
# 분석 전에 서로게이트는 U+FFFD로, 보이지 않는 문자·제어 문자·줄 구분자는 공백으로 바뀐다
# (글자 수는 그대로)
SANITIZED = str.maketrans(
    {0xD800: 0xFFFD, 0xDC00: 0xFFFD}
    | {code: 0x20 for code in (0x200B, 0x200D, 0xFEFF, 0x2028, 0x2029, 0x00, 0x1F, 0x85)}
)
# Sudachi가 공백에 붙여 버려 토큰에서 같이 빠질 수 있는 결합 문자
LOOSE_MARKS = frozenset(chr(code) for code in (0xFE0F, 0x20E3))


def visible(text: str) -> str:
    return "".join(c for c in text if not c.isspace() and c not in LOOSE_MARKS)


def random_texts(count: int) -> list[str]:
    rng = random.Random(20260714)
    return ["".join(rng.choices(ALPHABET, k=rng.randint(0, 80))) for _ in range(count)]


def check_contract(text: str) -> None:
    analyzed = text.translate(SANITIZED)
    tokens = tokenize(text)
    sentences = split_sentences(text)

    for token in tokens:
        assert utf16_slice(analyzed, token.start, token.end) == token.surface
        assert token.surface.strip()
        assert "\x00" not in token.surface
        for part in token.parts:
            assert token.start <= part.start < part.end <= token.end
            assert utf16_slice(analyzed, part.start, part.end) == part.surface
    assert [t.i for t in tokens] == list(range(len(tokens)))
    assert all(a.end <= b.start for a, b in pairwise(tokens))

    # 건너뛴 글자는 공백뿐이다
    assert visible("".join(t.surface for t in tokens)) == visible(analyzed)

    assert all(s.start < s.end for s in sentences)
    assert all(a.end <= b.start for a, b in pairwise(sentences))
    assert [s.s for s in sentences] == list(range(len(sentences)))
    # 모든 토큰의 시작은 정확히 한 문장 안에 있다. 단어(글자·숫자만으로 된 토큰)는 문장 경계를
    # 넘지 않는다. 기호는 Sudachi가 서로 이어 붙여 한 토큰으로 만들 수 있어 예외다
    for token in tokens:
        owners = [s for s in sentences if s.start <= token.start < s.end]
        assert len(owners) == 1
        if token.surface.isalnum():
            assert token.end <= owners[0].end


def test_random_texts_keep_the_token_and_sentence_contract() -> None:
    for text in random_texts(400):
        try:
            check_contract(text)
        except AssertionError as error:  # 어떤 입력이 깨뜨렸는지 보이게 한다
            raise AssertionError(f"계약 위반: {text!r}") from error
