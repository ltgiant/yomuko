from collections.abc import Iterator

import psycopg
import pytest
from psycopg.types.json import Jsonb

from yomuko_worker.analysis.lookup import DictEntryView, DictSense, analyze, lookup
from yomuko_worker.analysis.tokenize import Token, tokenize

pytestmark = pytest.mark.integration

# 합성 사전 (실제 JMdict 항목이 아니다). id는 테스트 전용 대역
ENTRIES = [
    # id, headwords, readings, senses, nf_rank
    (
        8000001,
        ["市場"],
        ["いちば"],
        [{"pos": ["n"], "en": ["marketplace"], "ko": ["시장", "장터"]}],
        10,
    ),
    (
        8000002,
        ["市場"],
        ["しじょう"],
        [{"pos": ["n"], "en": ["market (economic)"], "ko": ["시장"]}],
        5,
    ),
    (
        8000003,
        ["図書館"],
        ["としょかん"],
        [
            {"pos": ["n"], "en": ["library"], "ko": ["도서관"]},
            {"pos": ["n"], "en": ["old library"], "ko": [], "hidden": "rule:arch"},
        ],
        5,
    ),
    (8000004, ["本"], ["ほん"], [{"pos": ["n"], "en": ["book"], "ko": []}], 1),  # 아직 번역 전
    (8000005, ["借りる"], ["かりる"], [{"pos": ["v1"], "en": ["to borrow"], "ko": ["빌리다"]}], 3),
    (8000006, ["為る"], ["する"], [{"pos": ["vs-i"], "en": ["to do"], "ko": ["하다"]}], 1),
    (
        8000007,
        ["古語"],
        ["かりる"],  # 읽기만 같은 동음이의어 (원형이 일치하는 후보가 있으면 나오면 안 된다)
        [{"pos": ["n"], "en": ["x"], "ko": [], "hidden": "rule:arch"}],
        None,
    ),
]
PARTICLE_CASE = [
    # の: 명사 野(빈출)와 조사 の(가나 항목). 조사 토큰에는 조사 항목이 먼저 와야 한다
    (8000201, ["野"], ["の"], [{"pos": ["n"], "en": ["field"], "ko": ["들"]}], 2),
    (8000202, [], ["の"], [{"pos": ["prt"], "en": ["indicates possessive"], "ko": ["~의"]}], None),
    # ます: 명사 鱒(빈출 가정)와 조동사 ます
    (8000203, ["鱒"], ["ます"], [{"pos": ["n"], "en": ["trout"], "ko": ["송어"]}], 1),
    (8000204, [], ["ます"], [{"pos": ["aux-v"], "en": ["polite ending"], "ko": ["~ㅂ니다"]}], None),
    # 하나: 가나로 쓴 명사는 uk(보통 가나) 항목이 먼저
    (8000205, ["事"], ["こと"], [{"pos": ["n"], "en": ["thing"], "ko": ["일"], "misc": ["uk"]}], 5),
    (8000206, ["古都"], ["こと"], [{"pos": ["n"], "en": ["ancient city"], "ko": ["고도"]}], 1),
]
HANJA = [
    ("市", ["시"]),
    ("場", ["장"]),
    ("図", ["도"]),
    ("書", ["서"]),
    ("館", ["관"]),
    ("本", ["본"]),
]


@pytest.fixture
def db(conn: psycopg.Connection) -> Iterator[psycopg.Connection]:
    with conn.cursor() as cur:
        for entry_id, headwords, readings, senses, nf_rank in ENTRIES:
            cur.execute(
                """INSERT INTO dict_entry
                     (id, headwords, readings, senses, source_ver, en_hash, nf_rank, ko_status)
                   VALUES (%s, %s, %s, %s, 'test', 'h', %s, 'done')""",
                (entry_id, headwords, readings, Jsonb(senses), nf_rank),
            )
        cur.executemany("INSERT INTO hanja_reading (char, ko) VALUES (%s, %s)", HANJA)
    yield conn


def ids_for(conn: psycopg.Connection, text: str) -> dict[str, tuple[int, ...]]:
    tokens = tokenize(text)
    lookups, _ = lookup(conn, tokens)
    return {token.surface: found.dict_ids for token, found in zip(tokens, lookups, strict=True)}


def test_lemma_and_reading_match_ranks_first_then_other_readings(db: psycopg.Connection) -> None:
    found = ids_for(db, "市場で本を借りた。")
    # Sudachi는 市場을 しじょう로 읽는다. いちば 항목은 원형만 일치하는 대안으로 뒤에 붙는다
    assert found["市場"] == (8000002, 8000001)
    assert found["本"] == (8000004,)


def test_inflected_verbs_match_their_dictionary_form(db: psycopg.Connection) -> None:
    found = ids_for(db, "本を借りた。")
    assert found["借り"] == (8000005,)  # 원형 借りる로 찾고, 읽기만 같은 古語는 빠진다


def test_kana_lemmas_match_jmdict_readings(db: psycopg.Connection) -> None:
    found = ids_for(db, "勉強する。")
    assert found["する"] == (8000006,)


def test_symbols_are_not_looked_up(db: psycopg.Connection) -> None:
    found = ids_for(db, "本。")
    assert found["。"] == ()


def test_hanja_readings_attach_per_character(db: psycopg.Connection) -> None:
    tokens = tokenize("図書館で本を借りる。")
    lookups, _ = lookup(db, tokens)
    by_surface = {t.surface: found.hanja for t, found in zip(tokens, lookups, strict=True)}
    assert by_surface["図書館"] == (("図", ("도",)), ("書", ("서",)), ("館", ("관",)))
    assert by_surface["借りる"] == ()  # 借에는 이 테스트 사전에 음이 없다


def test_entry_views_hide_hidden_senses_and_keep_english(db: psycopg.Connection) -> None:
    _, entries = lookup(db, tokenize("図書館の本。"))

    assert entries[8000003] == DictEntryView(
        id=8000003,
        headwords=("図書館",),
        readings=("としょかん",),
        senses=(DictSense(pos=("n",), en=("library",), ko=("도서관",)),),
    )
    assert entries[8000004].senses[0].ko == ()  # 번역 전이면 영어만 있다


def test_entries_whose_senses_are_all_hidden_are_not_candidates(db: psycopg.Connection) -> None:
    db.execute("UPDATE dict_entry SET headwords = '{借りる}' WHERE id = 8000007")
    found = ids_for(db, "本を借りた。")
    assert 8000007 not in found["借り"]


def test_reading_only_matches_are_a_fallback(db: psycopg.Connection) -> None:
    def token(lemma: str, reading: str) -> Token:
        return Token(
            i=0, start=0, end=2, surface=lemma, lemma=lemma, reading=reading, pos=("名詞",)
        )

    # 사전에 없는 표기라도 읽기가 같으면 후보로 나온다
    lookups, _ = lookup(db, [token("嘘字", "としょかん")])
    assert lookups[0].dict_ids == (8000003,)
    # 원형이 일치하는 후보가 있으면 읽기만 일치하는 항목(古語)은 쓰지 않는다
    lookups, _ = lookup(db, [token("借りる", "かりる")])
    assert lookups[0].dict_ids == (8000005,)


def test_at_most_three_candidates_per_token(db: psycopg.Connection) -> None:
    for offset in range(5):
        db.execute(
            """INSERT INTO dict_entry
                 (id, headwords, readings, senses, source_ver, en_hash, nf_rank)
               VALUES (%s, '{本}', '{ほん}', %s, 'test', 'h', %s)""",
            (8000100 + offset, Jsonb([{"pos": ["n"], "en": ["dup"], "ko": []}]), 20 + offset),
        )
    assert len(ids_for(db, "本")["本"]) == 3


def test_analyze_combines_tokens_sentences_and_lookups(db: psycopg.Connection) -> None:
    result = analyze(db, "図書館で本を借りる。市場に行く。")

    assert [s.s for s in result.sentences] == [0, 1]
    assert len(result.tokens) == len(result.lookups)
    assert set(result.entries) >= {8000003, 8000004, 8000005}


@pytest.fixture
def particles(db: psycopg.Connection) -> psycopg.Connection:
    with db.cursor() as cur:
        for entry_id, headwords, readings, senses, nf_rank in PARTICLE_CASE:
            cur.execute(
                """INSERT INTO dict_entry
                     (id, headwords, readings, senses, source_ver, en_hash, nf_rank, ko_status)
                   VALUES (%s, %s, %s, %s, 'test', 'h', %s, 'done')""",
                (entry_id, headwords, readings, Jsonb(senses), nf_rank),
            )
    return db


def test_part_of_speech_decides_between_same_reading_entries(particles: psycopg.Connection) -> None:
    found = ids_for(particles, "図書館の本を借ります。")
    assert found["の"][0] == 8000202  # 조사 の
    assert found["ます"][0] == 8000204  # 조동사 ます


def test_kana_written_words_prefer_usually_kana_entries(particles: psycopg.Connection) -> None:
    def token(surface: str, lemma: str, reading: str) -> Token:
        return Token(
            i=0, start=0, end=2, surface=surface, lemma=lemma, reading=reading, pos=("名詞",)
        )

    lookups, _ = lookup(particles, [token("こと", "こと", "こと")])
    assert lookups[0].dict_ids[0] == 8000205  # 事(uk)가 古都보다 먼저


# 리뷰 반영: 순위·성능 -------------------------------------------------------------


def _insert(conn: psycopg.Connection, rows: list[tuple]) -> None:
    with conn.cursor() as cur:
        for entry_id, headwords, readings, senses, nf_rank, priority in rows:
            cur.execute(
                """INSERT INTO dict_entry
                     (id, headwords, readings, senses, source_ver, en_hash, nf_rank, priority,
                      ko_status)
                   VALUES (%s, %s, %s, %s, 'test', 'h', %s, %s, 'done')""",
                (entry_id, headwords, readings, Jsonb(senses), nf_rank, priority),
            )


def _token(surface: str, lemma: str, reading: str, pos: str = "名詞") -> Token:
    return Token(
        i=0, start=0, end=len(surface), surface=surface, lemma=lemma, reading=reading, pos=(pos,)
    )


def _sense(pos: str, en: str, misc: list[str] | None = None) -> list[dict]:
    sense = {"pos": [pos], "en": [en], "ko": []}
    if misc:
        sense["misc"] = misc
    return [sense]


def test_conjugated_verbs_match_dictionary_readings_by_stem(conn: psycopg.Connection) -> None:
    _insert(
        conn,
        [
            (8000401, ["上がる", "上る"], ["あがる"], _sense("v5r", "to rise"), 5, []),
            (8000402, ["上る", "登る"], ["のぼる"], _sense("v5r", "to climb"), 10, []),
        ],
    )
    lookups, _ = lookup(conn, [_token("上っ", "上る", "のぼっ", "動詞")])
    assert lookups[0].dict_ids[0] == 8000402  # 읽기 のぼ가 맞는 항목이 먼저


def test_katakana_dictionary_readings_match_hiragana_token_readings(
    conn: psycopg.Connection,
) -> None:
    _insert(
        conn,
        [
            (8000411, ["煙草"], ["えんそう"], _sense("n", "smoke grass"), 1, []),
            (8000412, ["煙草"], ["タバコ"], _sense("n", "tobacco"), 20, []),
        ],
    )
    lookups, _ = lookup(conn, [_token("煙草", "煙草", "たばこ")])
    assert lookups[0].dict_ids[0] == 8000412


def test_priority_tags_rank_common_words_first(conn: psycopg.Connection) -> None:
    _insert(
        conn,
        [
            (8000421, ["誤判"], ["ごはん"], _sense("n", "misjudgement"), 32, ["news2", "nf32"]),
            (8000422, ["ご飯"], ["ごはん"], _sense("n", "cooked rice"), 47, ["ichi1", "nf47"]),
        ],
    )
    lookups, _ = lookup(conn, [_token("ごはん", "ごはん", "ごはん")])
    assert lookups[0].dict_ids[0] == 8000422


def test_common_kana_verbs_use_the_preferred_entry(conn: psycopg.Connection) -> None:
    _insert(
        conn,
        [
            (8000431, ["要る"], ["いる"], _sense("v5r", "to need", ["uk"]), 10, ["news1", "nf10"]),
            (8000432, ["居る"], ["いる"], _sense("v1", "to be (animate)", ["uk"]), None, ["ichi1"]),
        ],
    )
    lookups, _ = lookup(conn, [_token("いる", "いる", "いる", "動詞")])
    assert lookups[0].dict_ids[0] == 8000432


def test_ascii_lemmas_match_fullwidth_headwords(conn: psycopg.Connection) -> None:
    _insert(conn, [(8000441, ["ＡＩ"], ["エーアイ"], _sense("n", "AI"), 5, [])])
    lookups, _ = lookup(conn, [_token("AI", "AI", "えーあい")])
    assert lookups[0].dict_ids == (8000441,)


def test_large_key_sets_are_queried_in_chunks_with_identical_results(
    conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    from yomuko_worker.analysis import lookup as lookup_module

    rows = [
        (8100000 + n, [f"語{n:04d}"], [f"よみ{n:04d}"], _sense("n", f"word {n}"), None, [])
        for n in range(600)
    ]
    _insert(conn, rows)
    tokens = [_token(f"語{n:04d}", f"語{n:04d}", f"よみ{n:04d}") for n in range(600)]

    monkeypatch.setattr(lookup_module, "_QUERY_CHUNK", 64)
    small, _ = lookup(conn, tokens)
    monkeypatch.setattr(lookup_module, "_QUERY_CHUNK", 10_000)
    whole, _ = lookup(conn, tokens)

    assert small == whole
    assert all(found.dict_ids == (8100000 + n,) for n, found in enumerate(small))
