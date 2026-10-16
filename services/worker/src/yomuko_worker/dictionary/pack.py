"""확장에 넣을 사전 팩을 만든다 (ADR-9, task L1).

확장은 서버 없이 이 팩만으로 단어를 찾는다. 사전 전체를 메모리에 올리지 않도록 조각으로 나눈다.

- `i/{n}.json` 색인: 정규화한 키(표제어·읽기) → `id * FLAG_RANGE + flags` 목록. 목록은 흔한
  항목부터(우선순위 등급 → 신문 빈도 → id). 플래그만으로 활용 종류 확인과 순위 매기기를 끝내고,
  뜻은 화면에 보여줄 항목만 읽는다.
- `b/{n}.json` 본문: id → [표제어들, 읽기들, 뜻(최대 MAX_SENSES)].
  뜻은 [품사 코드들, 글, 1=한국어/0=영어].
- `hanja.json`: 한자 → 한국 한자음들. `meta.json`: 형식 버전, 원본 버전, 출처 표시.

조각 번호 규칙과 플래그 값은 확장 조회기와 같아야 한다
(packages/contracts/fixtures/dict-pack.json을 양쪽 테스트가 함께 읽는다).
"""

import json
import shutil
from collections import defaultdict
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import psycopg

PACK_FORMAT = 1
INDEX_BUCKETS = 512
BODY_BUCKETS = 509  # JMdict id는 79%가 10의 배수라 2의 거듭제곱이면 짝수 조각에 몰린다
FLAG_RANGE = 262144
MAX_SENSES = 5  # 팝업이 보여주는 뜻 수 (apps/extension/src/popup/model.ts MAX_SENSES)

FLAGS: Mapping[str, int] = {
    "v1": 1,
    "v5": 2,
    "vk": 4,
    "vs": 8,  # する 자체와 愛する 같은 する 동사 (vs-i, vs-s)
    "adjI": 16,
    "vsNoun": 32,  # 勉強(する)처럼 する가 붙는 명사 (vs)
    "usuallyKana": 64,
    "readingOnly": 128,  # 키별 플래그: 이 키가 표제어가 아니라 읽기로만 이 항목에 닿는다
    "gradeUnit": 256,  # 우선순위 등급 0..2
    "nfUnit": 1024,  # 신문 빈도 순위 1..48, 없으면 0
    # 키별 플래그: 이 키를 만든 표기가 모두 가타카나를 담고 있다(ガス → がす). 히라가나 글은 이 키와
    # 맞추지 않는다(がすき의 がす가 ガス로 읽히지 않게)
    "katakanaKey": 65536,
    # 조사·조동사·계사·접속사 뜻이 있다(の, ぐらい, です). 히라가나로 쓰는 것이 보통이라
    # 한자 표제어의 읽기로만 맞아도 벌점을 주지 않는다
    "functionWord": 131072,
}

_FUNCTION_POS = frozenset({"prt", "aux", "aux-v", "aux-adj", "cop", "conj"})

LICENSE = (
    "JMdict (EDRDG, https://www.edrdg.org/edrdg/licence.html) CC BY-SA 4.0. "
    "한국어 뜻(JMdict-ko)은 그 2차 저작물로 같은 조건(CC BY-SA 4.0)을 따른다. "
    "한자음: Unicode Unihan Database (kHangul), Unicode License v3."
)

_TOP_PRIORITY = frozenset({"ichi1", "news1", "spec1", "gai1"})
_SECOND_PRIORITY = frozenset({"ichi2", "news2", "spec2", "gai2"})

_SELECT_ROWS = """
SELECT id, headwords, readings, senses, nf_rank, priority FROM dict_entry ORDER BY id
"""
_SELECT_HANJA = "SELECT char, ko FROM hanja_reading ORDER BY char"
_SELECT_SOURCE_VER = """
SELECT version FROM dict_source_load WHERE source = 'jmdict' ORDER BY loaded_at DESC LIMIT 1
"""


@dataclass(frozen=True)
class DictRow:
    id: int
    headwords: tuple[str, ...]
    readings: tuple[str, ...]
    senses: tuple[Mapping[str, Any], ...]
    nf_rank: int | None
    priority: tuple[str, ...]


@dataclass(frozen=True)
class Pack:
    index: dict[int, dict[str, list[int]]]  # 조각 번호 → 키 → 색인 값
    bodies: dict[int, dict[str, list[Any]]]  # 조각 번호 → str(id) → 본문
    hanja: dict[str, list[str]]
    meta: dict[str, Any]


def normalize_key(text: str) -> str:
    """가타카나를 히라가나로 바꾼다(ァ..ヶ). 확장은 페이지 글자도 같은 규칙으로 바꿔 찾는다."""
    return "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in text)


def _has_katakana(text: str) -> bool:
    return any("ァ" <= c <= "ヺ" for c in text)


def _is_kana(char: str) -> bool:
    return "ぁ" <= char <= "ヿ"


def shard_key(key: str) -> str:
    """가나 키는 앞 두 글자, 나머지는 첫 글자. 가나 첫 글자 하나로는 조각이 너무 크다(し 1.4MB)."""
    return key[:2] if _is_kana(key[0]) and len(key) >= 2 else key[:1]


def index_bucket(key: str, buckets: int = INDEX_BUCKETS) -> int:
    folded = 0
    for char in shard_key(key):
        folded = folded * 31 + ord(char)
    return folded % buckets


def body_bucket(entry_id: int, buckets: int = BODY_BUCKETS) -> int:
    return entry_id % buckets


def _visible(entry: DictRow) -> list[Mapping[str, Any]]:
    return [sense for sense in entry.senses if not sense.get("hidden")]


def _type_flags(code: str) -> int:
    if code in ("v1", "v1-s"):
        return FLAGS["v1"]
    if code.startswith("v5"):
        return FLAGS["v5"]
    if code == "vk":
        return FLAGS["vk"]
    if code in ("vs-i", "vs-s"):
        return FLAGS["vs"]
    if code in ("adj-i", "adj-ix"):
        return FLAGS["adjI"]
    if code == "vs":
        return FLAGS["vsNoun"]
    return 0


def _grade(priority: Iterable[str]) -> int:
    tags = set(priority)
    return 0 if tags & _TOP_PRIORITY else 1 if tags & _SECOND_PRIORITY else 2


def entry_flags(entry: DictRow) -> int:
    """키와 상관없는 항목 플래그 (보이는 뜻의 활용 종류, 보통 가나로 씀, 등급, 신문 빈도)."""
    visible = _visible(entry)
    flags = 0
    for sense in visible:
        for code in sense.get("pos") or ():
            flags |= _type_flags(code)
    # 서버 순위 규칙과 같다: 표제어 없는 가나 항목도 보통 가나로 쓰는 항목이다
    if not entry.headwords or any("uk" in (sense.get("misc") or ()) for sense in visible):
        flags |= FLAGS["usuallyKana"]
    if any(_FUNCTION_POS & set(sense.get("pos") or ()) for sense in visible):
        flags |= FLAGS["functionWord"]
    return (
        flags + _grade(entry.priority) * FLAGS["gradeUnit"] + (entry.nf_rank or 0) * FLAGS["nfUnit"]
    )


def _body(entry: DictRow, visible: Sequence[Mapping[str, Any]]) -> list[Any]:
    senses = []
    for sense in visible:
        ko, en = sense.get("ko") or [], sense.get("en") or []
        text = ", ".join(ko) if ko else "; ".join(en)
        if text:
            senses.append([list(sense.get("pos") or ()), text, 1 if ko else 0])
        if len(senses) == MAX_SENSES:
            break
    return [list(entry.headwords), list(entry.readings), senses]


def build_pack(
    rows: Iterable[DictRow],
    hanja: Iterable[tuple[str, Sequence[str]]],
    *,
    source_ver: str,
    created_at: str | None = None,
) -> Pack:
    # 키 → [(정렬 키, 색인 값)]
    keyed: dict[str, list[tuple[tuple[int, bool, int, int], int]]] = defaultdict(list)
    bodies: dict[int, dict[str, list[Any]]] = {n: {} for n in range(BODY_BUCKETS)}
    entries = 0
    for entry in rows:
        visible = _visible(entry)
        if not visible:
            continue  # 모든 뜻이 숨겨진 항목(고어 등)은 보여주지 않는다
        entries += 1
        flags = entry_flags(entry)
        order = (_grade(entry.priority), entry.nf_rank is None, entry.nf_rank or 0, entry.id)
        headword_keys = {normalize_key(h) for h in entry.headwords if h}
        # 키 → 히라가나만으로도 그 키가 되는 표기가 있는지
        plain: dict[str, bool] = defaultdict(bool)
        for spelling in (*entry.headwords, *entry.readings):
            if spelling:
                plain[normalize_key(spelling)] |= not _has_katakana(spelling)
        for key, has_plain in plain.items():
            value = entry.id * FLAG_RANGE + flags
            if key not in headword_keys:
                value += FLAGS["readingOnly"]
            if not has_plain:
                value += FLAGS["katakanaKey"]
            keyed[key].append((order, value))
        bodies[body_bucket(entry.id)][str(entry.id)] = _body(entry, visible)

    index: dict[int, dict[str, list[int]]] = {n: {} for n in range(INDEX_BUCKETS)}
    for key in sorted(keyed):
        index[index_bucket(key)][key] = [value for _, value in sorted(keyed[key])]
    return Pack(
        index=index,
        bodies=bodies,
        hanja={char: list(ko) for char, ko in hanja},
        meta={
            "format": PACK_FORMAT,
            "sourceVer": source_ver,
            "createdAt": created_at or datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "entries": entries,
            "keys": len(keyed),
            "indexBuckets": INDEX_BUCKETS,
            "bodyBuckets": BODY_BUCKETS,
            "flagRange": FLAG_RANGE,
            "license": LICENSE,
        },
    )


def _dump(path: Path, data: object) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def write_pack(pack: Pack, out_dir: Path) -> None:
    """옆 임시 디렉터리에 다 쓴 뒤 바꿔 끼운다. 이전 팩의 남은 조각이 섞이지 않는다."""
    staging = out_dir.parent / f".{out_dir.name}.tmp"
    retired = out_dir.parent / f".{out_dir.name}.old"
    for leftover in (staging, retired):
        shutil.rmtree(leftover, ignore_errors=True)
    (staging / "i").mkdir(parents=True)
    (staging / "b").mkdir()
    for bucket, keys in pack.index.items():
        _dump(staging / "i" / f"{bucket}.json", keys)
    for bucket, bodies in pack.bodies.items():
        _dump(staging / "b" / f"{bucket}.json", bodies)
    _dump(staging / "hanja.json", pack.hanja)
    _dump(staging / "meta.json", pack.meta)
    if out_dir.exists():
        out_dir.rename(retired)
    staging.rename(out_dir)
    shutil.rmtree(retired, ignore_errors=True)


def fetch_rows(conn: psycopg.Connection) -> Iterator[DictRow]:
    with conn.cursor(name="dict_pack") as cursor:
        cursor.execute(_SELECT_ROWS)
        for entry_id, headwords, readings, senses, nf_rank, priority in cursor:
            yield DictRow(
                entry_id, tuple(headwords), tuple(readings), tuple(senses), nf_rank, tuple(priority)
            )


def fetch_hanja(conn: psycopg.Connection) -> list[tuple[str, list[str]]]:
    return [(char, list(ko)) for char, ko in conn.execute(_SELECT_HANJA).fetchall()]


def fetch_source_ver(conn: psycopg.Connection) -> str:
    row = conn.execute(_SELECT_SOURCE_VER).fetchone()
    return row[0] if row else "unknown"
