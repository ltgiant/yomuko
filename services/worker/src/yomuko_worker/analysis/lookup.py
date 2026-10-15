"""토큰에 사전 후보와 한국 한자음을 붙인다 (task 2.2, docs/system_design.md §5 규칙 3·4).

기사 하나의 토큰에서 원형·읽기를 모아 사전을 찾고(키 200개씩 나눠 GIN 인덱스를 타게 한다),
한자음은 질의 한 번으로 읽는다.

후보 순위는 (원형+읽기 일치) 다음 (원형만 일치)로 최대 3개를 채운다. 원형만 일치하는 후보는
동형이의어(市場 いちば/しじょう)에서 분석기가 읽기를 잘못 골랐을 때의 대안이다. 읽기만 일치하는
후보는 원형 일치가 하나도 없을 때만 쓴다(동음이의어 잡음이 많다).

- 읽기는 히라가나로 맞춰 비교한다(JMdict 煙草 タバコ ↔ 토큰 たばこ). 활용하는 말은 Sudachi 읽기가
  활용형(上っ → のぼっ)이라 오쿠리가나를 뗀 어간끼리 비교한다(のぼ ↔ のぼる의 のぼ).
- 가나 원형(する, の)은 JMdict에서 표제어 없이 읽기에 있으므로 읽기와도 원형 일치로 본다.
- ASCII 원형(AI)은 JMdict의 전각 표제어(ＡＩ)와도 맞춘다.
- 같은 단계 안의 정렬: 흔한 가나 동사의 대표 항목(いる → 居る) > 품사 일치(助詞 → prt) >
  가나로 쓴 토큰이면 보통 가나로 쓰는 항목(표제어 없음·uk) > 우선순위 태그(ichi1 등) > 신문 빈도.
- 숨긴 sense는 보여주지 않고, 모든 sense가 숨겨진 항목은 후보에서 뺀다.
"""

import re
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import psycopg

from yomuko_worker.analysis.tokenize import Sentence, Token, split_sentences, tokenize

MAX_CANDIDATES = 3

# 키가 수백 개를 넘으면 플래너가 순차 탐색으로 바뀐다(리뷰 실측: 약 400개). 나눠서 묻는다
_QUERY_CHUNK = 200

# 사전을 찾지 않는 품사 (첫 단계)
_SKIP_POS = frozenset({"補助記号", "空白"})
_CONJUGATING_POS = frozenset({"動詞", "形容詞", "助動詞"})
_KANA_ONLY = re.compile(r"[ぁ-ゟ゠-ヿー]+")
_TRAILING_KANA = re.compile(r"[ぁ-ゟ゠-ヿー]+$")
_ASCII_PRINTABLE = re.compile(r"[!-~]+")
_CJK_IDEOGRAPH = re.compile("[㐀-䶿一-鿿豈-﫿\U00020000-\U0003347f]")

# 우선순위 태그 등급: 0 = 가장 흔함 (JMdict ke_pri/re_pri)
_TOP_PRIORITY = frozenset({"ichi1", "news1", "spec1", "gai1"})
_SECOND_PRIORITY = frozenset({"ichi2", "news2", "spec2", "gai2"})

# 가나로 쓰는 흔한 동사는 동음 항목이 많고 빈도 태그가 대표 뜻을 가리지 못한다
# (いる: 要る가 nf 태그로 居る보다 앞섬, なる: 生る가 成る보다 앞섬). 대표 항목을 정해 둔다
_PREFERRED_KANA_VERBS: Mapping[str, str] = {
    "いる": "居る",
    "なる": "成る",
    "ある": "有る",
    "いく": "行く",
    "くる": "来る",
    "いう": "言う",
    "みる": "見る",
    "できる": "出来る",
    "おく": "置く",
    "もらう": "貰う",
    "くれる": "呉れる",
    "しまう": "仕舞う",
}

_SELECT_CANDIDATES = """
SELECT id, headwords, readings, senses, nf_rank, priority
FROM dict_entry
WHERE headwords && %(keys)s OR readings && %(keys)s
"""

_SELECT_HANJA = "SELECT char, ko FROM hanja_reading WHERE char = ANY(%s)"

# Sudachi 품사 대분류 → 맞는 JMdict 품사 코드 접두사
_JMDICT_POS_PREFIXES: dict[str, tuple[str, ...]] = {
    "名詞": ("n", "num"),
    "代名詞": ("pn",),
    "動詞": ("v",),
    "形容詞": ("adj-i", "adj-ix"),
    "形状詞": ("adj-na",),
    "連体詞": ("adj-pn",),
    "副詞": ("adv",),
    "接続詞": ("conj",),
    "感動詞": ("int",),
    "助詞": ("prt",),
    "助動詞": ("aux",),
    "接頭辞": ("pref",),
    "接尾辞": ("suf", "n-suf", "ctr"),
}


@dataclass(frozen=True)
class DictSense:
    pos: tuple[str, ...]
    en: tuple[str, ...]
    ko: tuple[str, ...]  # 아직 번역 전이면 비어 있다 (화면은 영어로 대신 보여준다)


@dataclass(frozen=True)
class DictEntryView:
    id: int
    headwords: tuple[str, ...]
    readings: tuple[str, ...]
    senses: tuple[DictSense, ...]  # 숨긴 sense는 뺀다


@dataclass(frozen=True)
class TokenLookup:
    dict_ids: tuple[int, ...]
    hanja: tuple[tuple[str, tuple[str, ...]], ...]  # (한자, 한국 한자음들), 음이 없는 한자는 뺀다


@dataclass(frozen=True)
class Analysis:
    tokens: tuple[Token, ...]
    lookups: tuple[TokenLookup, ...]  # tokens와 같은 순서
    sentences: tuple[Sentence, ...]
    entries: dict[int, DictEntryView]  # 어느 토큰의 후보로든 쓰인 항목만


@dataclass(frozen=True)
class _Candidate:
    view: DictEntryView
    nf_rank: int | None
    usually_kana: bool  # 표제어가 없거나 uk(보통 가나로 씀) 태그가 있다
    priority_grade: int  # 0 = ichi1·news1·spec1·gai1, 1 = …2, 2 = 없음
    hira_readings: frozenset[str]


def analyze(conn: psycopg.Connection, text: str) -> Analysis:
    tokens = tokenize(text)
    lookups, entries = lookup(conn, tokens)
    return Analysis(
        tokens=tuple(tokens),
        lookups=tuple(lookups),
        sentences=tuple(split_sentences(text)),
        entries=entries,
    )


def lookup(
    conn: psycopg.Connection, tokens: Sequence[Token]
) -> tuple[list[TokenLookup], dict[int, DictEntryView]]:
    searchable = [token for token in tokens if _is_searchable(token)]
    keys = sorted({key for token in searchable for key in _query_keys(token)})
    index = _index(_fetch_candidates(conn, keys)) if keys else {}
    hanja = _fetch_hanja(
        conn, {c for token in tokens for c in _CJK_IDEOGRAPH.findall(token.surface)}
    )

    ranked_cache: dict[tuple[Any, ...], list[_Candidate]] = {}
    lookups: list[TokenLookup] = []
    used: dict[int, DictEntryView] = {}
    for token in tokens:
        ranked: list[_Candidate] = []
        if _is_searchable(token):
            cache_key = _rank_key(token)
            if cache_key not in ranked_cache:
                ranked_cache[cache_key] = _rank(token, _reachable(token, index))
            ranked = ranked_cache[cache_key]
        used.update((candidate.view.id, candidate.view) for candidate in ranked)
        lookups.append(
            TokenLookup(
                dict_ids=tuple(candidate.view.id for candidate in ranked),
                hanja=tuple(
                    (char, hanja[char])
                    for char in _CJK_IDEOGRAPH.findall(token.surface)
                    if char in hanja
                ),
            )
        )
    return lookups, used


def entry_views(conn: psycopg.Connection, ids: Iterable[int]) -> dict[int, DictEntryView]:
    """사전 항목을 지금 DB 상태로 읽는다. 분석 뒤에 생긴 번역도 응답에 반영하기 위함이다.

    없어졌거나 모든 sense가 숨겨진 항목은 돌려주지 않는다.
    """
    wanted = sorted(set(ids))
    if not wanted:
        return {}
    rows = conn.execute(
        "SELECT id, headwords, readings, senses FROM dict_entry WHERE id = ANY(%s)", (wanted,)
    ).fetchall()
    views = {}
    for entry_id, headwords, readings, senses in rows:
        visible = _visible_senses(senses)
        if visible:
            views[entry_id] = DictEntryView(
                id=entry_id, headwords=tuple(headwords), readings=tuple(readings), senses=visible
            )
    return views


def _is_searchable(token: Token) -> bool:
    return bool(token.pos) and token.pos[0] not in _SKIP_POS


def _to_hiragana(text: str) -> str:
    return "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in text)


def _to_katakana(text: str) -> str:
    return "".join(chr(ord(c) + 0x60) if "ぁ" <= c <= "ゖ" else c for c in text)


def _to_fullwidth(text: str) -> str:
    return "".join(chr(ord(c) + 0xFEE0) for c in text)


def _lemma_forms(token: Token) -> set[str]:
    forms = {token.lemma}
    if _ASCII_PRINTABLE.fullmatch(token.lemma):
        forms.add(_to_fullwidth(token.lemma))
    return forms


def _query_keys(token: Token) -> set[str]:
    reading = token.reading
    keys = _lemma_forms(token) | {reading, _to_hiragana(reading), _to_katakana(reading)}
    if _KANA_ONLY.fullmatch(token.lemma):
        keys |= {_to_hiragana(token.lemma), _to_katakana(token.lemma)}
    return {key for key in keys if key}


def _fetch_candidates(conn: psycopg.Connection, keys: Sequence[str]) -> list[_Candidate]:
    rows: dict[int, Sequence[Any]] = {}
    for start in range(0, len(keys), _QUERY_CHUNK):
        chunk = list(keys[start : start + _QUERY_CHUNK])
        for row in conn.execute(_SELECT_CANDIDATES, {"keys": chunk}).fetchall():
            rows[row[0]] = row
    candidates = []
    for entry_id, headwords, readings, senses, nf_rank, priority in rows.values():
        visible = _visible_senses(senses)
        if not visible:
            continue  # 모든 sense가 숨겨진 항목(고어 등)은 후보로 보여주지 않는다
        view = DictEntryView(
            id=entry_id, headwords=tuple(headwords), readings=tuple(readings), senses=visible
        )
        usually_kana = not headwords or any(
            "uk" in (sense.get("misc") or ()) for sense in senses if not sense.get("hidden")
        )
        tags = set(priority or ())
        grade = 0 if tags & _TOP_PRIORITY else 1 if tags & _SECOND_PRIORITY else 2
        candidates.append(
            _Candidate(
                view=view,
                nf_rank=nf_rank,
                usually_kana=usually_kana,
                priority_grade=grade,
                hira_readings=frozenset(_to_hiragana(r) for r in readings),
            )
        )
    return candidates


def _index(candidates: Iterable[_Candidate]) -> dict[str, list[_Candidate]]:
    """표제어와 (히라가나로 맞춘) 읽기 → 후보."""
    index: dict[str, list[_Candidate]] = defaultdict(list)
    for candidate in candidates:
        for key in set(candidate.view.headwords) | candidate.hira_readings:
            index[key].append(candidate)
    return index


def _reachable(token: Token, index: Mapping[str, list[_Candidate]]) -> list[_Candidate]:
    keys = _lemma_forms(token) | {_to_hiragana(token.reading), _to_hiragana(token.lemma)}
    seen: dict[int, _Candidate] = {}
    for key in keys:
        for candidate in index.get(key, ()):
            seen.setdefault(candidate.view.id, candidate)
    return list(seen.values())


def _visible_senses(senses: Iterable[Mapping[str, Any]]) -> tuple[DictSense, ...]:
    return tuple(
        DictSense(
            pos=tuple(sense.get("pos") or ()),
            en=tuple(sense.get("en") or ()),
            ko=tuple(sense.get("ko") or ()),
        )
        for sense in senses
        if not sense.get("hidden")
    )


def _rank_key(token: Token) -> tuple[Any, ...]:
    return (
        token.lemma,
        token.reading,
        token.pos[0],
        _trailing_kana_length(token.surface),
        bool(_KANA_ONLY.fullmatch(token.surface)),
    )


def _trailing_kana_length(text: str) -> int:
    match = _TRAILING_KANA.search(text)
    return len(match.group(0)) if match else 0


def _reading_matches(token: Token, candidate: _Candidate) -> bool:
    reading = _to_hiragana(token.reading)
    if token.pos[0] not in _CONJUGATING_POS or _KANA_ONLY.fullmatch(token.surface):
        return reading in candidate.hira_readings
    # 활용형 읽기(のぼっ)와 사전형 읽기(のぼる)는 오쿠리가나를 뗀 어간(のぼ)으로 비교한다
    stem = reading[: len(reading) - _trailing_kana_length(token.surface)]
    lemma_tail = _trailing_kana_length(token.lemma)
    return bool(stem) and any(
        entry_reading[: len(entry_reading) - lemma_tail] == stem
        for entry_reading in candidate.hira_readings
    )


def _rank(token: Token, candidates: Sequence[_Candidate]) -> list[_Candidate]:
    tiers: tuple[list[_Candidate], list[_Candidate], list[_Candidate]] = ([], [], [])
    lemma_forms = _lemma_forms(token)
    kana_lemma = _to_hiragana(token.lemma) if _KANA_ONLY.fullmatch(token.lemma) else None
    for candidate in candidates:
        lemma_match = bool(lemma_forms & set(candidate.view.headwords)) or (
            kana_lemma is not None and kana_lemma in candidate.hira_readings
        )
        reading_match = _reading_matches(token, candidate)
        if lemma_match and reading_match:
            tiers[0].append(candidate)
        elif lemma_match:
            tiers[1].append(candidate)
        elif reading_match:
            tiers[2].append(candidate)

    prefixes = _JMDICT_POS_PREFIXES.get(token.pos[0], ())
    written_in_kana = bool(_KANA_ONLY.fullmatch(token.surface))
    preferred = _PREFERRED_KANA_VERBS.get(token.lemma) if token.pos[0] == "動詞" else None

    def order(candidate: _Candidate) -> tuple[bool, bool, bool, int, bool, int, int]:
        pos_fits = any(
            code.startswith(prefixes) for sense in candidate.view.senses for code in sense.pos
        )
        kana_fits = candidate.usually_kana or not written_in_kana
        return (
            preferred not in candidate.view.headwords,
            not pos_fits,
            not kana_fits,
            candidate.priority_grade,
            candidate.nf_rank is None,
            candidate.nf_rank or 0,
            candidate.view.id,
        )

    for tier in tiers:
        tier.sort(key=order)
    ranked = tiers[0] + tiers[1] if tiers[0] or tiers[1] else tiers[2]
    return ranked[:MAX_CANDIDATES]


def _fetch_hanja(conn: psycopg.Connection, chars: set[str]) -> dict[str, tuple[str, ...]]:
    if not chars:
        return {}
    rows = conn.execute(_SELECT_HANJA, (sorted(chars),)).fetchall()
    return {char: tuple(ko) for char, ko in rows}
