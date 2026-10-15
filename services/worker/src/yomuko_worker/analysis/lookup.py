"""토큰에 사전 후보와 한국 한자음을 붙인다 (task 2.2, docs/system_design.md §5 규칙 3·4).

기사 하나의 토큰에서 원형·읽기를 모아 사전 질의 한 번, 한자음 질의 한 번으로 끝낸다.
후보 순위는 (원형+읽기 일치) 다음 (원형만 일치)로 최대 3개를 채운다. 원형만 일치하는 후보는
동형이의어(市場 いちば/しじょう)에서 분석기가 읽기를 잘못 골랐을 때의 대안이다. 읽기만 일치하는
후보는 원형 일치가 하나도 없을 때만 쓴다(동음이의어 잡음이 많다). 같은 단계 안에서는 신문
빈도(nf_rank)가 높은 항목이 먼저다. 다만 품사가 맞는 항목(조사 の → prt, 조동사 ます → aux-v)과,
가나로 쓴 토큰이면 보통 가나로 쓰는 항목(표제어 없음 또는 uk)을 빈도보다 앞에 둔다.

JMdict에서 가나로만 쓰는 말(する, こと)은 표제어 없이 읽기에만 있으므로, 가나 원형은 읽기와도
원형 일치로 본다. 숨긴 sense는 보여주지 않고, 모든 sense가 숨겨진 항목은 후보에서 뺀다.
"""

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import psycopg

from yomuko_worker.analysis.tokenize import Sentence, Token, split_sentences, tokenize

MAX_CANDIDATES = 3

# 사전을 찾지 않는 품사 (첫 단계)
_SKIP_POS = frozenset({"補助記号", "空白"})
_KANA_ONLY = re.compile(r"[ぁ-ゟ゠-ヿー]+")
_CJK_IDEOGRAPH = re.compile("[㐀-䶿一-鿿豈-﫿\U00020000-\U0003347f]")

_SELECT_CANDIDATES = """
SELECT id, headwords, readings, senses, nf_rank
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
    keys = sorted({key for token in searchable for key in (token.lemma, token.reading) if key})
    candidates = _fetch_candidates(conn, keys) if keys else []
    hanja = _fetch_hanja(
        conn, {c for token in tokens for c in _CJK_IDEOGRAPH.findall(token.surface)}
    )

    lookups: list[TokenLookup] = []
    used: dict[int, DictEntryView] = {}
    for token in tokens:
        ranked = _rank(token, candidates) if _is_searchable(token) else []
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
    """사전 항목을 지금 DB 상태로 읽는다. 분석 뒤에 생긴 번역도 응답에 반영하기 위함이다."""
    wanted = sorted(set(ids))
    if not wanted:
        return {}
    rows = conn.execute(
        "SELECT id, headwords, readings, senses FROM dict_entry WHERE id = ANY(%s)", (wanted,)
    ).fetchall()
    return {
        entry_id: DictEntryView(
            id=entry_id,
            headwords=tuple(headwords),
            readings=tuple(readings),
            senses=_visible_senses(senses),
        )
        for entry_id, headwords, readings, senses in rows
    }


def _is_searchable(token: Token) -> bool:
    return bool(token.pos) and token.pos[0] not in _SKIP_POS


def _fetch_candidates(conn: psycopg.Connection, keys: Sequence[str]) -> list[_Candidate]:
    rows = conn.execute(_SELECT_CANDIDATES, {"keys": list(keys)}).fetchall()
    candidates = []
    for entry_id, headwords, readings, senses, nf_rank in rows:
        visible = _visible_senses(senses)
        if not visible:
            continue  # 모든 sense가 숨겨진 항목(고어 등)은 후보로 보여주지 않는다
        view = DictEntryView(
            id=entry_id, headwords=tuple(headwords), readings=tuple(readings), senses=visible
        )
        usually_kana = not headwords or any(
            "uk" in (sense.get("misc") or ()) for sense in senses if not sense.get("hidden")
        )
        candidates.append(_Candidate(view=view, nf_rank=nf_rank, usually_kana=usually_kana))
    return candidates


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


def _rank(token: Token, candidates: Sequence[_Candidate]) -> list[_Candidate]:
    tiers: tuple[list[_Candidate], list[_Candidate], list[_Candidate]] = ([], [], [])
    lemma_is_kana = bool(_KANA_ONLY.fullmatch(token.lemma))
    for candidate in candidates:
        view = candidate.view
        lemma_match = token.lemma in view.headwords or (
            lemma_is_kana and token.lemma in view.readings
        )
        reading_match = token.reading in view.readings
        if lemma_match and reading_match:
            tiers[0].append(candidate)
        elif lemma_match:
            tiers[1].append(candidate)
        elif reading_match:
            tiers[2].append(candidate)
    prefixes = _JMDICT_POS_PREFIXES.get(token.pos[0], ())
    written_in_kana = bool(_KANA_ONLY.fullmatch(token.surface))

    def order(candidate: _Candidate) -> tuple[bool, bool, bool, int, int]:
        pos_fits = any(
            code.startswith(prefixes) for sense in candidate.view.senses for code in sense.pos
        )
        kana_fits = candidate.usually_kana or not written_in_kana
        return (
            not pos_fits,
            not kana_fits,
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
