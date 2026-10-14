"""JMdict(EDRDG) XML 스트리밍 파서.

DTD 내부 부분집합은 파서에 넘기지 않는다. 엔티티 선언은 태그 설명으로만 읽어 두고,
본문의 엔티티 참조(&n; 등)는 이름 그대로(n) 바꿔 넣는다. 그래서 XML 엔티티 확장이
일어나지 않고, 품사 같은 태그를 설명 문장 대신 짧은 코드로 얻는다.

고정 크기 청크로 읽어 한 줄이 아무리 길어도 메모리가 일정하다. 엔티티 참조가 청크
경계에서 잘리지 않게 끝의 미완성 참조는 다음 청크로 넘긴다. 형식이 이상하면
(선언 안 된 엔티티, ent_seq 누락, CDATA) 조용히 넘기지 않고 ValueError를 낸다.
"""

import gzip
import hashlib
import json
import re
from collections.abc import Iterable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from itertools import chain
from pathlib import Path
from types import MappingProxyType
from typing import TextIO
from xml.etree.ElementTree import Element, XMLPullParser

_XML_LANG = "{http://www.w3.org/XML/1998/namespace}lang"
_ENTITY_DECL = re.compile(r'<!ENTITY\s+([\w-]+)\s+"([^"]*)">')
_ENTITY_REF = re.compile(r"&([\w-]+);")
_PREDEFINED_ENTITIES = frozenset({"amp", "lt", "gt", "quot", "apos"})
_VERSION_COMMENT = re.compile(r"<!--\s*JMdict created:\s*(\S+)\s*-->")
_ROOT_START = re.compile(r"<JMdict[\s>]")
_NEWSPAPER_RANK = re.compile(r"nf(\d{2})")
_OPTIONAL_SENSE_FIELDS = ("en_types", "misc", "field", "dial", "info", "stagk", "stagr", "xref")

_CHUNK_SIZE = 1 << 16
_MAX_PROLOG = 1 << 20  # 실제 머리말(DTD)은 약 30KB
_MAX_ENTITY_TAIL = 64  # 엔티티 이름은 짧다. 이보다 길면 닫히지 않은 참조로 본다
_EN_HASH_VERSION = "v2"
# 번역·숨김 판단이 기대는 필드. 품사·참조(xref)·비고(info)만 바뀌면 번역을 유지한다
_TRANSLATION_FIELDS = ("en", "en_types", "misc", "field", "dial", "stagk", "stagr")


@dataclass(frozen=True)
class Sense:
    pos: tuple[str, ...]
    en: tuple[str, ...]
    # en과 같은 길이. 일반 동의어는 "", 설명·직역 등은 g_type(expl, lit, fig, tm).
    # 모두 일반이면 빈 튜플
    en_types: tuple[str, ...] = ()
    misc: tuple[str, ...] = ()
    field: tuple[str, ...] = ()
    dial: tuple[str, ...] = ()
    info: tuple[str, ...] = ()
    stagk: tuple[str, ...] = ()
    stagr: tuple[str, ...] = ()
    xref: tuple[str, ...] = ()

    def to_json(self) -> dict[str, list[str]]:
        """DB `senses` jsonb 원소. 한국어 뜻(ko)은 나중에 채울 빈 자리로 둔다."""
        data: dict[str, list[str]] = {"pos": list(self.pos), "en": list(self.en), "ko": []}
        for name in _OPTIONAL_SENSE_FIELDS:
            values: tuple[str, ...] = getattr(self, name)
            if values:
                data[name] = list(values)
        return data


@dataclass(frozen=True)
class Entry:
    id: int
    headwords: tuple[str, ...]
    readings: tuple[str, ...]
    senses: tuple[Sense, ...]
    priority: tuple[str, ...] = ()

    @property
    def nf_rank(self) -> int | None:
        """신문 빈도 순위 묶음(nf01 = 상위 500단어). 없으면 None."""
        ranks = [int(m.group(1)) for tag in self.priority if (m := _NEWSPAPER_RANK.fullmatch(tag))]
        return min(ranks) if ranks else None

    def senses_json(self) -> list[dict[str, list[str]]]:
        return [sense.to_json() for sense in self.senses]

    def en_hash(self) -> str:
        """번역·숨김 판단이 기대는 부분(영어 뜻, 종류, 용법 태그)만의 해시.

        값이 바뀌면 한국어 번역과 숨김 판단이 낡은 것이다.
        """
        source = [
            [list(getattr(sense, name)) for name in _TRANSLATION_FIELDS] for sense in self.senses
        ]
        digest = hashlib.sha256(json.dumps(source, ensure_ascii=False).encode()).hexdigest()
        return f"{_EN_HASH_VERSION}:{digest}"

    def source_hash(self) -> str:
        """저장하는 원문 전체의 해시. 바뀐 행만 다시 쓰는 데 쓴다."""
        payload = {
            "headwords": list(self.headwords),
            "readings": list(self.readings),
            "priority": list(self.priority),
            "senses": [
                {key: value for key, value in sense.items() if key != "ko"}
                for sense in self.senses_json()
            ],
        }
        encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode()
        return hashlib.sha256(encoded).hexdigest()


@dataclass(frozen=True)
class JMdictMeta:
    version: str | None
    tags: Mapping[str, str]


@contextmanager
def read_jmdict(
    path: Path, chunk_size: int = _CHUNK_SIZE
) -> Iterator[tuple[JMdictMeta, Iterator[Entry]]]:
    """JMdict 파일(.xml 또는 .gz)을 열어 메타데이터와 항목 이터레이터를 준다."""
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as stream:
        chunks = _read_chunks(stream, chunk_size)
        prolog, body_start = _split_prolog(chunks)
        tags = {m.group(1): m.group(2) for m in _ENTITY_DECL.finditer(prolog)}
        created = _VERSION_COMMENT.search(prolog)
        meta = JMdictMeta(
            version=created.group(1) if created else None,
            tags=MappingProxyType(tags),
        )
        yield meta, _iter_entries(chain([body_start], chunks), meta.tags)


def _read_chunks(stream: TextIO, size: int) -> Iterator[str]:
    carry = ""
    while chunk := stream.read(size):
        text = carry + chunk
        amp = text.rfind("&")
        if amp != -1 and ";" not in text[amp:]:
            carry, text = text[amp:], text[:amp]
            if len(carry) > _MAX_ENTITY_TAIL:
                raise ValueError("닫히지 않은 엔티티 참조가 있습니다")
        else:
            carry = ""
        if text:
            yield text
    if carry:
        yield carry


def _split_prolog(chunks: Iterator[str]) -> tuple[str, str]:
    buffer = ""
    for chunk in chunks:
        buffer += chunk
        if root := _ROOT_START.search(buffer):
            return buffer[: root.start()], buffer[root.start() :]
        if len(buffer) > _MAX_PROLOG:
            break
    raise ValueError("JMdict 루트 요소를 찾지 못했습니다")


def _iter_entries(chunks: Iterable[str], tags: Mapping[str, str]) -> Iterator[Entry]:
    def to_code(match: re.Match[str]) -> str:
        name = match.group(1)
        if name in _PREDEFINED_ENTITIES:
            return match.group(0)
        if name not in tags:
            raise ValueError(f"선언되지 않은 엔티티: &{name};")
        return name

    parser = XMLPullParser(events=("start", "end"))
    root: Element | None = None
    for chunk in chunks:
        if "<![CDATA[" in chunk:
            raise ValueError("CDATA 구간은 지원하지 않습니다")
        parser.feed(_ENTITY_REF.sub(to_code, chunk))
        for event, element in parser.read_events():
            if event == "start":
                root = root if root is not None else element
            elif element.tag == "entry":
                yield _to_entry(element)
                if root is not None:
                    root.clear()  # 처리한 항목을 버려 메모리를 일정하게 유지
    parser.close()


def _texts(parent: Element, tag: str) -> tuple[str, ...]:
    return tuple(text for child in parent.findall(tag) if (text := _full_text(child)))


def _full_text(element: Element) -> str:
    return "".join(element.itertext()).strip()


def _to_entry(element: Element) -> Entry:
    ent_seq = (element.findtext("ent_seq") or "").strip()
    if not ent_seq.isdigit():
        raise ValueError(f"ent_seq가 없거나 숫자가 아닙니다: {ent_seq!r}")
    kanji = element.findall("k_ele")
    readings = element.findall("r_ele")
    priority = sorted(
        {tag for k in kanji for tag in _texts(k, "ke_pri")}
        | {tag for r in readings for tag in _texts(r, "re_pri")}
    )
    senses: list[Sense] = []
    previous_pos: tuple[str, ...] = ()
    for sense in element.findall("sense"):
        # JMdict 규칙: pos가 없는 sense는 앞 sense의 pos를 따른다 (언어와 무관하게 문서 순서)
        pos = _texts(sense, "pos") or previous_pos
        previous_pos = pos
        glosses = [
            (text, gloss.get("g_type", ""))
            for gloss in sense.findall("gloss")
            if gloss.get(_XML_LANG, "eng") == "eng" and (text := _full_text(gloss))
        ]
        if not glosses:
            continue
        gloss_types = tuple(kind for _, kind in glosses)
        senses.append(
            Sense(
                pos=pos,
                en=tuple(text for text, _ in glosses),
                en_types=gloss_types if any(gloss_types) else (),
                misc=_texts(sense, "misc"),
                field=_texts(sense, "field"),
                dial=_texts(sense, "dial"),
                info=_texts(sense, "s_inf"),
                stagk=_texts(sense, "stagk"),
                stagr=_texts(sense, "stagr"),
                xref=_texts(sense, "xref"),
            )
        )
    return Entry(
        id=int(ent_seq),
        headwords=tuple((k.findtext("keb") or "").strip() for k in kanji),
        readings=tuple((r.findtext("reb") or "").strip() for r in readings),
        senses=tuple(senses),
        priority=tuple(priority),
    )
