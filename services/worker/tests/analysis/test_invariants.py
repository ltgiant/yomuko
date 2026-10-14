"""무작위 텍스트로 토큰·문장 계약을 확인하는 속성 테스트 (시드 고정)."""

import random
from itertools import pairwise

from tests.analysis.helpers import utf16_slice
from yomuko_worker.analysis.tokenize import split_sentences, tokenize

# 한자 복합어, 가타카나, 이모지, 보충 평면 한자, 괄호·문장 끝 기호, 공백까지 섞는다
ALPHABET = [
    *"今日は雨ですが国際協力機構理事長。！？!?「」『』（）()\n\r \t",
    *"😀𠮟ABCabc123１２３コンピューターカタカナ、…ー〜々",
    # 전각 공백, ZWSP, BOM, 짝 없는 서로게이트(앞·뒤)
    *(chr(code) for code in (0x3000, 0x200B, 0xFEFF, 0xD800, 0xDC00)),
]
# 분석 전에 서로게이트는 U+FFFD로, 보이지 않는 문자는 공백으로 바뀐다 (글자 수는 그대로)
SANITIZED = str.maketrans({0xD800: 0xFFFD, 0xDC00: 0xFFFD, 0x200B: 0x20, 0xFEFF: 0x20})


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
        for part in token.parts:
            assert token.start <= part.start < part.end <= token.end
            assert utf16_slice(analyzed, part.start, part.end) == part.surface
    assert [t.i for t in tokens] == list(range(len(tokens)))
    assert all(a.end <= b.start for a, b in pairwise(tokens))

    # 건너뛴 글자는 공백뿐이다
    assert "".join(t.surface for t in tokens) == "".join(analyzed.split())

    assert all(s.start < s.end for s in sentences)
    assert all(a.end <= b.start for a, b in pairwise(sentences))
    assert [s.s for s in sentences] == list(range(len(sentences)))
    # 모든 토큰은 정확히 한 문장에 들어간다
    for token in tokens:
        owners = [s for s in sentences if s.start <= token.start and token.end <= s.end]
        assert len(owners) == 1


def test_random_texts_keep_the_token_and_sentence_contract() -> None:
    for text in random_texts(400):
        try:
            check_contract(text)
        except AssertionError as error:  # 어떤 입력이 깨뜨렸는지 보이게 한다
            raise AssertionError(f"계약 위반: {text!r}") from error
