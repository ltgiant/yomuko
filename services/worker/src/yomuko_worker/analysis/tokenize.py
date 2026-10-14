"""기사 본문 토큰화와 문장 분할 (SudachiPy, core 사전).

브라우저가 보낸 본문 텍스트를 토큰·문장으로 바꾸고, 오프셋은 브라우저가 그대로 쓰도록
**UTF-16 코드 유닛**(JS 문자열 인덱스)으로 돌려준다 (system_design.md §2, §5).
Python `str`은 코드 포인트 단위라서 응답 직전에 한 번에 변환한다. 이모지나 𠮟 같은
보충 평면 문자가 있어도 어긋나지 않는다.

- 스레드 안전: Sudachi `Tokenizer` 한 개를 여러 스레드가 동시에 쓰면 오류가 난다
  ("Tokenizer is already in use"). 사전(`Dictionary`)은 프로세스에 하나만 읽어 공유하고,
  `Tokenizer`는 스레드마다 하나씩 만든다. 락으로 직렬화하지 않아서 Sudachi가 GIL을
  놓는 동안 다른 스레드가 같이 돈다.
- 입력 한도: 본문은 최대 20,000자다. Sudachi는 입력이 UTF-8로 49,149바이트를 넘으면
  오류를 내는데, 일본어 2만 자는 약 6만 바이트다. 그래서 길면 줄바꿈·문장 끝에서
  나눠 분석한다. 구분 지점이 없는 아주 긴 덩어리만 글자 수로 자르며, 이때 자른 자리의
  토큰은 정확하지 않을 수 있다.
- 짝 없는 서로게이트(`\\ud800` 등)는 Sudachi가 받지 못해 U+FFFD로 바꿔 분석한다.
  둘 다 1유닛이라 오프셋은 그대로다. ZWSP·BOM 같은 보이지 않는 서식 문자는 공백으로
  바꿔 분석하고 토큰에서 뺀다.
"""

import re
import threading
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from itertools import accumulate

from sudachipy import Dictionary, Morpheme, SplitMode, Tokenizer

MAX_TEXT_LENGTH = 20_000  # system_design.md §3

# Sudachi 입력 한도(49,149바이트)보다 한참 아래로 잡는다
_MAX_CHUNK_BYTES = 30_000
# 분석을 나눌 수 있는 자리: 줄바꿈과 문장 끝 기호 바로 뒤
_CHUNK_BREAK = re.compile(r"[^\n\r。！？!?]*[\n\r。！？!?]+|[^\n\r。！？!?]+")
_LONE_SURROGATE = re.compile("[\ud800-\udfff]")
# 보이지 않는 서식 문자(Cf): 소프트 하이픈, ZWSP·ZWNJ·ZWJ·방향 표시, 단어 결합자, BOM
_INVISIBLE_CHARS = "\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff"
_INVISIBLE = re.compile(f"[{_INVISIBLE_CHARS}]")
_BLANK = re.compile(f"[\\s{_INVISIBLE_CHARS}]*")
_ASTRAL = re.compile("[\U00010000-\U0010ffff]")
# 한자 복합어: 2자 이상이 모두 한자(々 〆 〇 포함)
_KANJI_COMPOUND = re.compile(
    "[\u3005-\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\U00020000-\U000323af]{2,}"
)
_KATAKANA = re.compile("[\u30a0-\u30ff\u31f0-\u31ff\uff66-\uff9f]+")

# 가타카나 → 히라가나: ァ(30A1)…ヶ(30F6)는 0x60 아래, ヽヾ는 ゝゞ
_TO_HIRAGANA = {
    **{code: code - 0x60 for code in range(0x30A1, 0x30F7)},
    0x30FD: 0x309D,
    0x30FE: 0x309E,
}
# Sudachi는 기호(補助記号)의 읽기에 자리표시자 'キゴウ'를 넣는다
_SYMBOL_READING = "キゴウ"
_WHITESPACE_POS = "空白"
_SYMBOL_POS = frozenset({"補助記号", _WHITESPACE_POS})

_SENTENCE_END = frozenset("。！？!?‼⁇⁈⁉｡")
_ASCII_SENTENCE_END = frozenset("!?")
_OPENING = frozenset("「『（(")
_CLOSING = frozenset("」』）)")
# 문장 끝 기호 바로 뒤에 붙어 같은 문장에 남는 닫는 기호
_TRAILING_CLOSING = _CLOSING | frozenset("”’")
_LINE_BREAKS = frozenset("\n\r\u2028\u2029")


@dataclass(frozen=True)
class Part:
    """한자 복합어를 SplitMode.A로 더 쪼갠 단위. 오프셋은 본문 전체 기준 UTF-16이다."""

    start: int
    end: int
    surface: str
    lemma: str
    reading: str


@dataclass(frozen=True)
class Token:
    i: int
    start: int  # UTF-16 코드 유닛, 끝은 포함하지 않음
    end: int
    surface: str
    lemma: str  # Sudachi 사전형(dictionary_form). 전각 영숫자 등은 정규화된다
    reading: str  # 히라가나. 가타카나 표기(외래어)는 가타카나 그대로
    pos: tuple[str, ...]  # 끝의 '*'를 뗀 Sudachi 품사
    parts: tuple[Part, ...] = ()


@dataclass(frozen=True)
class Sentence:
    s: int
    start: int  # UTF-16 코드 유닛, 끝은 포함하지 않음
    end: int


def utf16_offsets(text: str) -> Sequence[int]:
    """코드 포인트 인덱스 → UTF-16 코드 유닛 오프셋 표. 한 번 훑어서 만든다.

    `result[i]`는 `text[:i]`의 UTF-16 길이이고 `0 <= i <= len(text)`이다. 끝 오프셋(배타)도
    같은 표로 바꿀 수 있게 길이가 `len(text) + 1`이다. 보충 평면 문자가 없으면 두 단위가
    같아서 `range`를 돌려준다. 짝 없는 서로게이트는 JS처럼 1유닛이다.
    """
    if _ASTRAL.search(text) is None:
        return range(len(text) + 1)
    return list(accumulate((2 if ord(char) > 0xFFFF else 1 for char in text), initial=0))


def tokenize(text: str) -> list[Token]:
    """본문을 SplitMode.C 토큰으로 나눈다. 공백·개행만 있는 토큰은 뺀다.

    `Token.i`는 남은 토큰의 순번이라 0부터 빈틈없이 이어진다. 빈 텍스트는 `[]`,
    20,000자를 넘으면 `ValueError`. 오프셋은 입력 텍스트 그대로의 UTF-16 위치다.
    `surface`는 그 구간의 글자이고, `lemma`는 Sudachi가 정규화한 사전형이라 전각 숫자·
    영문은 반각이 된다(`１０` → `10`).
    """
    _check_length(text)
    text = _sanitize(text)
    offsets = utf16_offsets(text)
    tokenizer = _tokenizer()
    tokens: list[Token] = []
    for chunk_start, chunk_end in _chunk_spans(text):
        for morpheme in tokenizer.tokenize(text[chunk_start:chunk_end], SplitMode.C):
            surface = morpheme.surface()
            if not (_is_blank(surface) or morpheme.part_of_speech()[0] == _WHITESPACE_POS):
                tokens.append(_to_token(len(tokens), morpheme, surface, chunk_start, offsets))
    return tokens


def split_sentences(text: str) -> list[Sentence]:
    """`。！？`(와 `!?`)와 줄바꿈 기준으로 문장을 나눈다.

    - `「」『』（）()` 안의 문장 끝 기호에서는 나누지 않는다. 줄바꿈은 항상 나누고
      괄호 깊이를 0으로 되돌린다(닫지 않은 괄호가 뒤쪽 문서 전체를 삼키지 않게).
    - 문장 끝 기호가 연달아 오면(`！？`, `。。`) 한 문장이고, 바로 뒤의 닫는 기호
      (`」』）)”’`)도 같은 문장에 남는다.
    - 반각 `!?`가 영숫자에 바로 붙어 있으면(URL 쿼리, `Yahoo!JAPAN`) 나누지 않는다.
    - 문장의 앞뒤 공백은 잘라내고, 빈 문장은 만들지 않는다.

    토큰이 문장 경계를 가로지르는 일은 기호가 한 토큰으로 붙은 드문 경우뿐이다(`!⋯` 등).
    토큰이 속한 문장은 `token.start`가 들어 있는 문장으로 정한다.
    """
    _check_length(text)
    offsets = utf16_offsets(text)
    sentences: list[Sentence] = []
    for start, end in _sentence_spans(text):
        start, end = _trim(text, start, end)
        if start < end:
            sentences.append(Sentence(len(sentences), offsets[start], offsets[end]))
    return sentences


def warm_up() -> None:
    """사전을 미리 읽어 첫 요청이 느려지지 않게 한다. 서버 시작 시 부른다."""
    tokenize("今日は雨です。")


_dictionary_lock = threading.Lock()
_dictionary: Dictionary | None = None
_local = threading.local()


def _load_dictionary() -> Dictionary:
    return Dictionary(dict="core")


def _shared_dictionary() -> Dictionary:
    """프로세스 전체가 공유하는 사전. 처음 부르는 스레드가 읽고, 나머지는 기다린다."""
    global _dictionary
    with _dictionary_lock:
        if _dictionary is None:
            _dictionary = _load_dictionary()
        return _dictionary


def _tokenizer() -> Tokenizer:
    """현재 스레드 전용 Tokenizer. 사전은 공유하므로 만드는 비용은 작다."""
    tokenizer: Tokenizer | None = getattr(_local, "tokenizer", None)
    if tokenizer is None:
        tokenizer = _shared_dictionary().tokenizer(SplitMode.C)
        _local.tokenizer = tokenizer
    return tokenizer


def _check_length(text: str) -> None:
    if len(text) > MAX_TEXT_LENGTH:
        raise ValueError(f"본문은 최대 {MAX_TEXT_LENGTH:,}자입니다 (받은 길이: {len(text):,}자)")


def _sanitize(text: str) -> str:
    """Sudachi가 받을 수 있는 형태로 바꾼다. 글자 수(코드 포인트)는 그대로다.

    짝 없는 서로게이트는 U+FFFD로, 보이지 않는 서식 문자는 공백으로 바꾼다. 서식 문자를
    그대로 두면 Sudachi가 옆 토큰에 붙여 버려 문장 경계를 가로지르는 토큰이 생긴다.
    """
    return _INVISIBLE.sub(" ", _LONE_SURROGATE.sub("\ufffd", text))


def _is_blank(text: str) -> bool:
    """공백, 개행, 보이지 않는 서식 문자로만 이루어졌는가. 빈 문자열도 그렇다.

    빈 표층형은 Sudachi가 입력 정규화로 '…'을 '...' 세 토큰으로 펼칠 때 뒤의 둘로 나온다.
    길이 0인 토큰이라 오프셋을 가질 수 없어 뺀다(첫 토큰이 '…' 전체를 가진다).
    """
    return _BLANK.fullmatch(text) is not None


def _chunk_spans(text: str) -> Iterator[tuple[int, int]]:
    """Sudachi 입력 한도 안에 들도록 나눈 [시작, 끝) 코드 포인트 범위."""
    if len(text.encode()) <= _MAX_CHUNK_BYTES:
        if text:
            yield 0, len(text)
        return
    start = size = 0
    for match in _CHUNK_BREAK.finditer(text):
        piece_start, piece_end = match.span()
        piece = len(text[piece_start:piece_end].encode())
        if piece > _MAX_CHUNK_BYTES:  # 구분 지점이 없는 덩어리는 글자 수로 자른다
            if start < piece_start:
                yield start, piece_start
            step = max(1, _MAX_CHUNK_BYTES // 4)  # 한 글자는 UTF-8로 최대 4바이트
            for cut in range(piece_start, piece_end, step):
                yield cut, min(cut + step, piece_end)
            start, size = piece_end, 0
        elif size + piece > _MAX_CHUNK_BYTES:
            yield start, piece_start
            start, size = piece_start, piece
        else:
            size += piece
    if start < len(text):
        yield start, len(text)


def _to_token(i: int, morpheme: Morpheme, surface: str, base: int, offsets: Sequence[int]) -> Token:
    return Token(
        i=i,
        start=offsets[base + morpheme.begin()],
        end=offsets[base + morpheme.end()],
        surface=surface,
        lemma=morpheme.dictionary_form(),
        reading=_reading(morpheme, surface),
        pos=_trim_pos(morpheme.part_of_speech()),
        parts=_parts(morpheme, surface, base, offsets),
    )


def _parts(morpheme: Morpheme, surface: str, base: int, offsets: Sequence[int]) -> tuple[Part, ...]:
    """한자 복합어이고 SplitMode.A가 둘 이상으로 나누면 그 조각들. 아니면 빈 튜플."""
    if _KANJI_COMPOUND.fullmatch(surface) is None:
        return ()
    pieces = morpheme.split(SplitMode.A, add_single=False)
    if len(pieces) < 2:
        return ()
    return tuple(
        Part(
            start=offsets[base + piece.begin()],
            end=offsets[base + piece.end()],
            surface=piece.surface(),
            lemma=piece.dictionary_form(),
            reading=_reading(piece, piece.surface()),
        )
        for piece in pieces
    )


def _reading(morpheme: Morpheme, surface: str) -> str:
    reading = morpheme.reading_form()
    if reading == _SYMBOL_READING and morpheme.part_of_speech()[0] in _SYMBOL_POS:
        return surface  # 기호에 'きごう'라는 읽기를 붙이지 않는다
    return reading if _is_katakana(surface) else _to_hiragana(reading)


def _is_katakana(surface: str) -> bool:
    """표층형이 모두 가타카나(ー・ 반각 포함)인가. 외래어는 읽기도 가타카나로 둔다."""
    return _KATAKANA.fullmatch(surface) is not None


def _to_hiragana(reading: str) -> str:
    return reading.translate(_TO_HIRAGANA)


def _trim_pos(pos: Sequence[str]) -> tuple[str, ...]:
    """끝에 이어진 '*'만 뗀다. 가운데의 '*'는 자리를 지켜야 해서 둔다."""
    end = len(pos)
    while end > 0 and pos[end - 1] == "*":
        end -= 1
    return tuple(pos[:end])


def _sentence_spans(text: str) -> Iterator[tuple[int, int]]:
    """[시작, 끝) 코드 포인트 범위. 앞뒤 공백은 아직 자르지 않았다."""
    length = len(text)
    start = depth = i = 0
    while i < length:
        char = text[i]
        if char in _LINE_BREAKS:
            yield start, i
            start, depth, i = i + 1, 0, i + 1
        elif char in _OPENING:
            depth += 1
            i += 1
        elif char in _CLOSING:
            depth = max(0, depth - 1)
            i += 1
        elif char in _SENTENCE_END and depth == 0:
            end = _end_of_terminators(text, i)
            if _is_boundary(text, end):
                yield start, end
                start = end
            i = end
        else:
            i += 1
    yield start, length


def _end_of_terminators(text: str, i: int) -> int:
    """`i`에서 시작하는 문장 끝 기호 묶음과 그 뒤에 붙는 닫는 기호의 끝(배타)."""
    end = i + 1
    while end < len(text) and (text[end] in _SENTENCE_END or text[end] in _TRAILING_CLOSING):
        end += 1
    return end


def _is_boundary(text: str, end: int) -> bool:
    """반각 !? 가 영숫자에 바로 붙어 있으면(URL, 'Yahoo!JAPAN') 문장 끝이 아니다."""
    if text[end - 1] not in _ASCII_SENTENCE_END or end >= len(text):
        return True
    following = text[end]
    return not (following.isascii() and following.isalnum())


def _trim(text: str, start: int, end: int) -> tuple[int, int]:
    while start < end and _is_blank(text[start]):
        start += 1
    while end > start and _is_blank(text[end - 1]):
        end -= 1
    return start, end
