import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import psycopg
import pytest
from psycopg.types.json import Jsonb

from yomuko_worker.dictionary.cli import main
from yomuko_worker.dictionary.pack import (
    BODY_BUCKETS,
    FLAG_RANGE,
    FLAGS,
    INDEX_BUCKETS,
    DictRow,
    body_bucket,
    build_pack,
    entry_flags,
    fetch_rows,
    index_bucket,
    normalize_key,
    shard_key,
    write_pack,
)

# 확장 조회기(apps/extension/src/dictionary)도 같은 파일을 읽는다
SHARED = json.loads(
    (Path(__file__).resolve().parents[4] / "packages/contracts/fixtures/dict-pack.json").read_text(
        encoding="utf-8"
    )
)

V1, V5, VK, VS = FLAGS["v1"], FLAGS["v5"], FLAGS["vk"], FLAGS["vs"]
ADJ_I, VS_NOUN, UK, READING_ONLY = (
    FLAGS["adjI"],
    FLAGS["vsNoun"],
    FLAGS["usuallyKana"],
    FLAGS["readingOnly"],
)
GRADE, NF, KATAKANA = FLAGS["gradeUnit"], FLAGS["nfUnit"], FLAGS["katakanaKey"]


def sense(pos: list[str], en: list[str], ko: list[str] | None = None, **extra: Any) -> dict:
    return {"pos": pos, "en": en, **({"ko": ko} if ko is not None else {}), **extra}


def row(
    entry_id: int,
    headwords: tuple[str, ...],
    readings: tuple[str, ...],
    senses: list[dict],
    nf_rank: int | None = None,
    priority: tuple[str, ...] = (),
) -> DictRow:
    return DictRow(entry_id, headwords, readings, tuple(senses), nf_rank, priority)


def index_of(pack: Any, key: str) -> list[tuple[int, int]]:
    values = pack.index[index_bucket(key)][key]
    return [(value // FLAG_RANGE, value % FLAG_RANGE) for value in values]


# 공유 규칙 -------------------------------------------------------------------


def test_constants_match_shared_fixture() -> None:
    assert (
        SHARED["indexBuckets"],
        SHARED["bodyBuckets"],
        SHARED["flagRange"],
    ) == (INDEX_BUCKETS, BODY_BUCKETS, FLAG_RANGE)
    assert SHARED["flags"] == FLAGS


@pytest.mark.parametrize("case", SHARED["normalize"], ids=lambda c: c["in"])
def test_normalize_key(case: dict[str, str]) -> None:
    assert normalize_key(case["in"]) == case["out"]


@pytest.mark.parametrize("case", SHARED["shards"], ids=lambda c: c["key"])
def test_index_bucket(case: dict[str, Any]) -> None:
    assert shard_key(case["key"]) == case["shardKey"]
    assert index_bucket(case["key"]) == case["index"]


@pytest.mark.parametrize("case", SHARED["bodies"], ids=lambda c: str(c["id"]))
def test_body_bucket(case: dict[str, int]) -> None:
    assert body_bucket(case["id"]) == case["index"]


# 항목 플래그 ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("pos", "expected"),
    [
        (["v1", "vt"], V1),
        (["v1-s"], V1),
        (["v5k-s"], V5),
        (["v5r", "vi"], V5),
        (["vk"], VK),
        (["vs-i"], VS),
        (["vs-s"], VS),
        (["adj-ix"], ADJ_I),
        (["n", "vs"], VS_NOUN),
        (["n", "adj-no"], 0),
        (["prt"], FLAGS["functionWord"]),
        (["aux-v"], FLAGS["functionWord"]),
        (["cop"], FLAGS["functionWord"]),
        (["conj"], FLAGS["functionWord"]),
    ],
)
def test_entry_flags_from_pos(pos: list[str], expected: int) -> None:
    flags = entry_flags(row(1, ("x",), ("x",), [sense(pos, ["a"])]))
    assert flags % GRADE + (flags & FLAGS["functionWord"]) == expected


def test_entry_flags_treat_kana_only_entries_as_usually_kana() -> None:
    assert entry_flags(row(1, (), ("テレビ",), [sense(["n"], ["tv"])])) % GRADE == UK


def test_entry_flags_combine_visible_senses_usually_kana_grade_and_rank() -> None:
    entry = row(
        1,
        ("居る",),
        ("いる",),
        [
            sense(["v1"], ["to be"], misc=["uk"]),
            sense(["v5r"], ["hidden"], hidden="archaic"),
        ],
        nf_rank=7,
        priority=("ichi2", "nf07"),
    )

    assert entry_flags(entry) == V1 | UK | 1 * GRADE | 7 * NF


@pytest.mark.parametrize(
    ("priority", "grade"),
    [(("news1", "nf01"), 0), (("gai2",), 1), (("spec2", "ichi1"), 0), ((), 2)],
)
def test_entry_flags_grade(priority: tuple[str, ...], grade: int) -> None:
    flags = entry_flags(row(1, ("x",), ("x",), [sense(["n"], ["a"])], priority=priority))

    assert flags // GRADE % 4 == grade


# 팩 ---------------------------------------------------------------------------


def test_build_pack_indexes_headwords_and_readings_by_normalized_key() -> None:
    pack = build_pack(
        [
            row(
                1358280,
                ("食べる", "喰べる"),
                ("たべる",),
                [sense(["v1", "vt"], ["to eat"], ["먹다"])],
            ),
            row(1080510, (), ("テレビ",), [sense(["n"], ["television"], ["텔레비전"])]),
        ],
        [],
        source_ver="JMdict test",
    )

    assert index_of(pack, "食べる") == [(1358280, V1 | 2 * GRADE)]
    assert index_of(pack, "喰べる") == [(1358280, V1 | 2 * GRADE)]
    assert index_of(pack, "たべる") == [(1358280, V1 | 2 * GRADE | READING_ONLY)]
    # 표제어 없는 가나 항목은 읽기가 곧 표제어다
    assert index_of(pack, "てれび") == [(1080510, UK | 2 * GRADE | READING_ONLY | KATAKANA)]
    assert "テレビ" not in pack.index[index_bucket("テレビ")]


def test_build_pack_marks_a_key_as_headword_when_it_is_also_a_reading() -> None:
    pack = build_pack(
        [row(1, ("ボール",), ("ボール",), [sense(["n"], ["ball"], ["공"])])], [], source_ver="v"
    )

    assert index_of(pack, "ぼーる") == [(1, 2 * GRADE | KATAKANA)]


def test_build_pack_marks_keys_that_only_come_from_katakana_spellings() -> None:
    pack = build_pack(
        [
            row(1, ("煙草",), ("たばこ", "タバコ"), [sense(["n"], ["tobacco"], ["담배"])]),
            row(2, ("サボる",), ("サボる",), [sense(["v5r"], ["skip"], ["빼먹다"])]),
        ],
        [],
        source_ver="v",
    )

    assert index_of(pack, "たばこ") == [(1, 2 * GRADE | READING_ONLY)]
    assert index_of(pack, "さぼる") == [(2, V5 | 2 * GRADE | KATAKANA)]


def test_build_pack_orders_each_key_by_grade_then_newspaper_rank_then_id() -> None:
    entries = [
        row(5, ("a",), ("あ",), [sense(["n"], ["e"])]),
        row(4, ("b",), ("あ",), [sense(["n"], ["d"])], nf_rank=30, priority=("nf30",)),
        row(3, ("c",), ("あ",), [sense(["n"], ["c"])], nf_rank=2, priority=("news2", "nf02")),
        row(2, ("d",), ("あ",), [sense(["n"], ["b"])], nf_rank=9, priority=("news2", "nf09")),
        row(1, ("e",), ("あ",), [sense(["n"], ["a"])], priority=("ichi1",)),
    ]

    pack = build_pack(entries, [], source_ver="v")

    assert [entry_id for entry_id, _ in index_of(pack, "あ")] == [1, 3, 2, 4, 5]


def test_build_pack_bodies_keep_visible_senses_with_korean_or_english_text() -> None:
    senses = [
        sense(["n"], ["one", "uno"], ["하나", "일"]),
        sense(["n"], ["hidden"], ["숨김"], hidden="archaic"),
        sense(["adv"], ["two"], []),
        sense(["n"], [], []),
        *(sense(["n"], [f"s{i}"], [f"뜻{i}"]) for i in range(10)),
    ]

    pack = build_pack([row(1358280, ("一",), ("いち",), senses)], [], source_ver="v")

    body = pack.bodies[body_bucket(1358280)]["1358280"]
    assert body[0] == ["一"]
    assert body[1] == ["いち"]
    assert body[2][:3] == [[["n"], "하나, 일", 1], [["adv"], "two", 0], [["n"], "뜻0", 1]]
    assert len(body[2]) == 5


def test_build_pack_skips_entries_whose_senses_are_all_hidden() -> None:
    pack = build_pack(
        [row(9, ("古",), ("ふる",), [sense(["n"], ["old"], ["옛"], hidden="archaic")])],
        [],
        source_ver="v",
    )

    assert all(not keys for keys in pack.index.values())
    assert all(not bodies for bodies in pack.bodies.values())
    assert pack.meta["entries"] == 0


def test_build_pack_fills_every_bucket_and_records_meta_and_hanja() -> None:
    pack = build_pack(
        [row(1, ("一",), ("いち",), [sense(["num"], ["one"], ["하나"])])],
        [("一", ["일"]), ("料", ["료", "요"])],
        source_ver="JMdict 2026-10-01",
        created_at="2026-10-16T00:00:00Z",
    )

    assert sorted(pack.index) == list(range(INDEX_BUCKETS))
    assert sorted(pack.bodies) == list(range(BODY_BUCKETS))
    assert pack.hanja == {"一": ["일"], "料": ["료", "요"]}
    assert pack.meta == {
        "format": 1,
        "sourceVer": "JMdict 2026-10-01",
        "createdAt": "2026-10-16T00:00:00Z",
        "entries": 1,
        "keys": 2,
        "indexBuckets": INDEX_BUCKETS,
        "bodyBuckets": BODY_BUCKETS,
        "flagRange": FLAG_RANGE,
        "license": pack.meta["license"],
    }
    assert "CC BY-SA 4.0" in pack.meta["license"]


def test_write_pack_replaces_the_previous_pack(tmp_path: Path) -> None:
    out = tmp_path / "dict"
    (out / "i").mkdir(parents=True)
    (out / "i" / "stale.json").write_text("{}")
    pack = build_pack(
        [row(1358280, ("食べる",), ("たべる",), [sense(["v1"], ["to eat"], ["먹다"])])],
        [("食", ["식"])],
        source_ver="v",
        created_at="t",
    )

    write_pack(pack, out)

    assert not (out / "i" / "stale.json").exists()
    assert len(list((out / "i").iterdir())) == INDEX_BUCKETS
    assert len(list((out / "b").iterdir())) == BODY_BUCKETS
    index = json.loads((out / "i" / f"{index_bucket('食べる')}.json").read_text(encoding="utf-8"))
    assert index == {"食べる": [1358280 * FLAG_RANGE + V1 + 2 * GRADE]}
    assert json.loads((out / "hanja.json").read_text(encoding="utf-8")) == {"食": ["식"]}
    assert json.loads((out / "meta.json").read_text(encoding="utf-8"))["entries"] == 1
    assert not list(tmp_path.glob(".dict*"))  # 임시 디렉터리를 남기지 않는다


# DB --------------------------------------------------------------------------

TEST_IDS = [9_900_001, 9_900_002]


def _insert(conn: psycopg.Connection) -> None:
    conn.execute(
        "INSERT INTO dict_entry (id, headwords, readings, senses, source_ver, en_hash, priority,"
        " nf_rank) VALUES (%s, %s, %s, %s, 'test', '', %s, %s), (%s, %s, %s, %s, 'test', '', '{}',"
        " NULL)",
        (
            TEST_IDS[0],
            ["試験"],
            ["しけん"],
            Jsonb([{"pos": ["n", "vs"], "en": ["exam"], "ko": ["시험"]}]),
            ["news1", "nf05"],
            5,
            TEST_IDS[1],
            [],
            ["テスト"],
            Jsonb([{"pos": ["n"], "en": ["test"], "hidden": "dup"}]),
        ),
    )


@pytest.mark.integration
def test_fetch_rows_streams_entries_in_id_order(conn: psycopg.Connection) -> None:
    _insert(conn)

    fetched = [entry for entry in fetch_rows(conn) if entry.id in TEST_IDS]

    assert fetched == [
        DictRow(
            TEST_IDS[0],
            ("試験",),
            ("しけん",),
            ({"pos": ["n", "vs"], "en": ["exam"], "ko": ["시험"]},),
            5,
            ("news1", "nf05"),
        ),
        DictRow(
            TEST_IDS[1],
            (),
            ("テスト",),
            ({"pos": ["n"], "en": ["test"], "hidden": "dup"},),
            None,
            (),
        ),
    ]


@pytest.fixture
def committed_entries(db_url: str) -> Iterator[None]:
    """CLI는 별도 연결로 읽으므로 커밋하고, 끝나면 직접 지운다."""
    with psycopg.connect(db_url) as setup:
        _insert(setup)
    yield
    with psycopg.connect(db_url) as cleanup:
        cleanup.execute("DELETE FROM dict_entry WHERE id = ANY(%s)", (TEST_IDS,))


@pytest.mark.integration
@pytest.mark.usefixtures("committed_entries")
def test_cli_writes_the_pack(db_url: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("DATABASE_URL", db_url)

    main(["pack", "--out", str(tmp_path / "dict")])

    index = json.loads(
        (tmp_path / "dict" / "i" / f"{index_bucket('試験')}.json").read_text(encoding="utf-8")
    )
    assert index["試験"][0] // FLAG_RANGE == TEST_IDS[0]
    # 모든 뜻이 숨겨진 항목은 팩에 없다
    readings = json.loads(
        (tmp_path / "dict" / "i" / f"{index_bucket('てすと')}.json").read_text(encoding="utf-8")
    )
    assert all(value // FLAG_RANGE != TEST_IDS[1] for value in readings.get("てすと", []))
    meta = json.loads((tmp_path / "dict" / "meta.json").read_text(encoding="utf-8"))
    assert meta["format"] == 1
