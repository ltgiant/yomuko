"""Unihan(Unicode) 한자 한국어 읽기 스트리밍 파서.

Unihan.zip 안의 Unihan_Readings.txt에서 한국 한자음(kHangul)을 읽는다. 줄 형식은
`U+XXXX<탭>필드<탭>값`이고, kHangul 값은 `음절:출처코드`를 공백으로 이은 목록이다
(예: `온:N 은:N`). 음절은 가나다순으로 나열돼 표준 음이 뒤에 올 수 있다 (北 = `배:0N 북:0E`).
출처 코드에 E가 든 음(0E, 1E, E, 0EN)이 표준 음이라, 그런 음을 앞으로 옮기고(안정 정렬)
나머지는 원래 순서를 지킨다. 그 밖의 코드 내용은 해석하지 않고 버린다.

일본 신자체(区·発·駅·経 등)에는 kHangul이 없고 구자체(區·發·驛·經)에만 있다. 그래서 읽기가
없는 글자는 Unihan_Variants.txt의 이형자 관계를 한 단계만 따라 이형자의 읽기를 빌린다.
글자 자신에게 읽기가 있으면 이형자는 보지 않는다.

줄 단위로 읽어 메모리가 일정하다. 형식이 이상한 줄은 조용히 넘기지 않고 파일 이름과 줄 번호가
담긴 ValueError를 낸다.
"""

import re
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from io import TextIOWrapper
from pathlib import Path
from typing import NamedTuple, TextIO
from zipfile import ZipFile

READINGS_NAME = "Unihan_Readings.txt"
VARIANTS_NAME = "Unihan_Variants.txt"

# 읽기를 빌려 올 이형자 필드. 믿을 만한 순서이며, 이 순서에서 처음으로 읽기를 준 필드만 쓴다.
# - kJapaneseOldVariant: 일본 신자체 → 구자체. 区→區, 発→發, 駅→驛, 経→經을 정확히 잇는다
# - kTraditionalVariant: 간체·신자체 → 정체 (内→內, 税→稅). 한 글자에 정체가 여럿일 수 있다
# - kZVariant: 자형만 다른 같은 글자 (説→說)
# - kSemanticVariant: 뜻만 같은 이형자. 읽기가 다를 수 있어 가장 약한 근거라 마지막에 둔다 (歳→歲)
# kSimplifiedVariant(정체 → 간체)·kSpecializedSemanticVariant(뜻이 갈린 이형자)·
# kSpoofingVariant(비슷해 보이는 다른 글자)는 읽기가 같다고 볼 수 없어 쓰지 않는다
FALLBACK_FIELDS = (
    "kJapaneseOldVariant",
    "kTraditionalVariant",
    "kZVariant",
    "kSemanticVariant",
)
# 이형자가 여럿일 때 읽기가 있는 이형자들의 읽기가 서로 같아야 쓰는 필드. 갈리면 어느 쪽이
# 맞는지 알 수 없어 그 필드는 건너뛴다 (臈 → {석, 납, 랍}처럼 합치면 틀린 음이 섞인다).
# kJapaneseOldVariant·kZVariant는 이형자가 사실상 하나라 합쳐도 된다
_AGREEMENT_FIELDS = frozenset({"kTraditionalVariant", "kSemanticVariant"})

_CODE_POINT = re.compile(r"U\+([0-9A-F]{4,6})")
_HANGUL_VALUE = re.compile(r"([가-힣]+)(?::([^\s:]+))?")  # 음절[:출처코드]
_DATE_COMMENT = re.compile(r"#\s*Date:\s*(\d{4}-\d{2}-\d{2})\b")
_UNICODE_VERSION_COMMENT = re.compile(r"#\s*Unicode Version\s+(\d+(?:\.\d+)*)\s*$")
_MAX_QUOTED_LINE = 80  # 오류 메시지에 싣는 원문 줄의 최대 길이


@dataclass(frozen=True)
class HanjaReading:
    char: str
    ko: tuple[str, ...]
    # 글자 자신에게 읽기가 없어 이형자에서 빌려 왔을 때 그 관계의 Unihan 필드 이름
    variant_field: str | None = None


@dataclass(frozen=True)
class UnihanMeta:
    version: str | None


class _Record(NamedTuple):
    line_no: int
    line: str
    char: str = ""
    field: str = ""
    value: str = ""


@contextmanager
def read_unihan(path: Path) -> Iterator[tuple[UnihanMeta, Iterator[HanjaReading]]]:
    """Unihan.zip을 열어 버전과 한자 읽기 이터레이터를 준다.

    직접 읽기를 가진 글자가 파일 순서대로 먼저 나오고, 이형자에서 빌린 글자가 뒤따른다.
    """
    with ZipFile(path) as archive:
        members = set(archive.namelist())
        for name in (READINGS_NAME, VARIANTS_NAME):
            if name not in members:
                raise ValueError(f"zip에 {name}이(가) 없습니다: {path.name}")
        meta = UnihanMeta(version=_read_version(archive))
        with _open_text(archive, READINGS_NAME) as lines:
            direct = dict(parse_hangul(lines, READINGS_NAME))
        yield meta, _iter_rows(archive, direct)


def parse_hangul(
    lines: Iterable[str], source: str = "Unihan"
) -> Iterator[tuple[str, tuple[str, ...]]]:
    """kHangul 줄에서 (글자, 한글 음절 목록)을 준다.

    출처 코드에 E가 든 음을 앞으로 옮기고(안정 정렬), 중복 음절은 처음 것만 남긴다.
    """
    seen: set[str] = set()
    for record in _records(lines, source):
        if record.field != "kHangul":
            continue
        if record.char in seen:
            raise _bad_line(source, record, "kHangul이 같은 글자에 두 번 나옵니다")
        seen.add(record.char)
        tokens: list[tuple[str, str]] = []
        for token in record.value.split(" "):
            match = _HANGUL_VALUE.fullmatch(token)
            if match is None:
                raise _bad_line(source, record, "한글 음절[:출처코드] 형식이 아닙니다")
            tokens.append((match.group(1), match.group(2) or ""))
        tokens.sort(key=lambda token: "E" not in token[1])  # 안정 정렬: E가 든 음이 먼저
        yield record.char, tuple(dict.fromkeys(syllable for syllable, _ in tokens))


def parse_variants(
    lines: Iterable[str], source: str = "Unihan"
) -> Iterator[tuple[str, str, tuple[str, ...]]]:
    """FALLBACK_FIELDS 줄에서 (글자, 필드, 이형자 목록)을 준다. 이형자 값의 `<출처`는 버린다."""
    for record in _records(lines, source):
        if record.field not in FALLBACK_FIELDS:
            continue
        targets = []
        for token in record.value.split(" "):
            code, bracket, origin = token.partition("<")
            char = _to_char(code)
            if char is None or (bracket and not origin):
                raise _bad_line(source, record, "U+XXXX[<출처] 형식이 아닙니다")
            targets.append(char)
        yield record.char, record.field, tuple(targets)


def _records(lines: Iterable[str], source: str) -> Iterator[_Record]:
    """주석과 빈 줄을 건너뛰고 모든 데이터 줄의 모양(탭 3칸, 코드 포인트)을 검사한다."""
    for line_no, raw in enumerate(lines, start=1):
        line = raw.rstrip("\r\n")
        if not line or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) != 3:
            raise _bad_line(source, _Record(line_no, line), "탭으로 나뉜 세 칸이 아닙니다")
        char = _to_char(parts[0])
        if char is None:
            raise _bad_line(source, _Record(line_no, line), "코드 포인트가 U+XXXX 형식이 아닙니다")
        yield _Record(line_no, line, char, parts[1], parts[2])


def _to_char(code: str) -> str | None:
    """`U+5730` 같은 표기를 글자로 바꾼다. 형식·범위가 틀리면 None."""
    match = _CODE_POINT.fullmatch(code)
    if match is None:
        return None
    number = int(match.group(1), 16)
    if number > 0x10FFFF or 0xD800 <= number <= 0xDFFF:
        return None
    return chr(number)


def _bad_line(source: str, record: _Record, reason: str) -> ValueError:
    quoted = record.line[:_MAX_QUOTED_LINE]
    return ValueError(
        f"{source} {record.line_no}번째 줄이 올바르지 않습니다 ({reason}): {quoted!r}"
    )


@contextmanager
def _open_text(archive: ZipFile, name: str) -> Iterator[TextIO]:
    with archive.open(name) as raw:
        yield TextIOWrapper(raw, encoding="utf-8")


def _read_version(archive: ZipFile) -> str | None:
    """Readings 머리말의 날짜와 유니코드 버전으로 `Unicode 18.0.0 (2026-07-31)` 꼴을 만든다."""
    date = version = None
    with _open_text(archive, READINGS_NAME) as lines:
        for line in lines:
            if not line.startswith("#"):
                if line.strip():
                    break  # 데이터가 시작되면 머리말은 끝
                continue
            if match := _DATE_COMMENT.match(line):
                date = match.group(1)
            elif match := _UNICODE_VERSION_COMMENT.match(line.rstrip()):
                version = match.group(1)
    return f"Unicode {version} ({date})" if date and version else None


def _iter_rows(archive: ZipFile, direct: dict[str, tuple[str, ...]]) -> Iterator[HanjaReading]:
    for char, ko in direct.items():
        yield HanjaReading(char, ko)
    yield from _iter_variant_rows(archive, direct)


def _iter_variant_rows(
    archive: ZipFile, direct: dict[str, tuple[str, ...]]
) -> Iterator[HanjaReading]:
    # 읽기가 없는 글자만 후보로 모은다 (필드별 이형자 목록, 파일에 처음 나온 순서)
    candidates: dict[str, dict[str, list[str]]] = {}
    with _open_text(archive, VARIANTS_NAME) as lines:
        for char, field, targets in parse_variants(lines, VARIANTS_NAME):
            if char not in direct:
                candidates.setdefault(char, {}).setdefault(field, []).extend(targets)
    for char, by_field in candidates.items():
        for field in FALLBACK_FIELDS:
            if ko := _borrow(char, field, by_field.get(field, ()), direct):
                yield HanjaReading(char, ko, field)
                break


def _borrow(
    char: str, field: str, targets: Iterable[str], direct: dict[str, tuple[str, ...]]
) -> tuple[str, ...]:
    """이형자들의 읽기를 합친다. 합의 필드에서 읽기가 서로 다르면 빈 튜플."""
    readings = [direct[t] for t in dict.fromkeys(targets) if t != char and t in direct]
    if field in _AGREEMENT_FIELDS and len({frozenset(ko) for ko in readings}) > 1:
        return ()
    return tuple(dict.fromkeys(syllable for ko in readings for syllable in ko))
