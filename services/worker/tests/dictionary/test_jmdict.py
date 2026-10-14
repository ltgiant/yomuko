import gzip
from dataclasses import replace
from pathlib import Path

import pytest

from yomuko_worker.dictionary.jmdict import Entry, Sense, read_jmdict

FIXTURE = Path(__file__).parent / "fixtures" / "jmdict_sample.xml"
PROLOG = '<?xml version="1.0"?>\n<!DOCTYPE JMdict [\n<!ENTITY n "noun">\n]>\n'


@pytest.fixture(scope="module")
def parsed() -> tuple[str | None, dict[str, str], list[Entry]]:
    with read_jmdict(FIXTURE) as (meta, entries):
        return meta.version, dict(meta.tags), list(entries)


def by_id(entries: list[Entry], entry_id: int) -> Entry:
    return next(e for e in entries if e.id == entry_id)


def write(tmp_path: Path, body: str, prolog: str = PROLOG) -> Path:
    path = tmp_path / "sample.xml"
    path.write_text(prolog + body, encoding="utf-8")
    return path


def entry_xml(inner: str, ent_seq: str = "1") -> str:
    return f"<JMdict>\n<entry><ent_seq>{ent_seq}</ent_seq>{inner}</entry>\n</JMdict>\n"


# 메타데이터 ------------------------------------------------------------------


def test_reads_version_from_header_comment(parsed) -> None:
    assert parsed[0] == "2099-01-01"


def test_version_is_none_without_header_comment(tmp_path: Path) -> None:
    path = write(tmp_path, entry_xml("<r_ele><reb>て</reb></r_ele>"))
    with read_jmdict(path) as (meta, _):
        assert meta.version is None


def test_collects_tag_descriptions_from_dtd(parsed) -> None:
    tags = parsed[1]
    assert tags["n"] == "noun (common) (futsuumeishi)"
    assert tags["v5r"] == "Godan verb with 'ru' ending"


# 항목 파싱 -------------------------------------------------------------------


def test_parses_every_entry(parsed) -> None:
    assert [e.id for e in parsed[2]] == [9000001, 9000002, 9000003, 9000004, 9000005]


def test_kanji_entry_fields(parsed) -> None:
    entry = by_id(parsed[2], 9000001)
    assert entry.headwords == ("地区",)
    assert entry.readings == ("ちく",)
    assert entry.senses == (Sense(pos=("n",), en=("district", "section")),)


def test_keeps_entity_names_as_tag_codes(parsed) -> None:
    assert by_id(parsed[2], 9000002).senses[0].pos == ("v5r", "vi")


def test_sense_without_pos_inherits_previous_pos(parsed) -> None:
    entry = by_id(parsed[2], 9000002)
    assert entry.senses[1].pos == ("v5r", "vi")
    assert entry.senses[1].en == ("to date (from)",)


def test_pos_inherits_through_a_dropped_non_english_sense(parsed) -> None:
    entry = by_id(parsed[2], 9000005)
    assert [(s.pos, s.en) for s in entry.senses] == [
        (("n",), ("first sample",)),
        (("vi",), ("third sample",)),
    ]


def test_kana_only_entry_has_no_headwords(parsed) -> None:
    entry = by_id(parsed[2], 9000003)
    assert entry.headwords == ()
    assert entry.readings == ("スマートフォン",)


def test_skips_non_english_glosses(parsed) -> None:
    sense = by_id(parsed[2], 9000003).senses[0]
    assert sense.en == ("smartphone",)
    assert sense.field == ("comp",)


def test_decodes_predefined_xml_entities_and_extra_fields(parsed) -> None:
    sense = by_id(parsed[2], 9000004).senses[0]
    assert sense.en == ("Q&A sample gloss",)
    assert sense.misc == ("uk",)
    assert sense.info == ("informal sample note",)


def test_keeps_gloss_types_aligned_with_glosses(parsed) -> None:
    assert by_id(parsed[2], 9000004).senses[0].en_types == ("expl",)
    assert by_id(parsed[2], 9000005).senses[1].en_types == ("lit",)
    assert by_id(parsed[2], 9000001).senses[0].en_types == ()


def test_gloss_text_includes_nested_markup(tmp_path: Path) -> None:
    path = write(tmp_path, entry_xml("<sense><pos>&n;</pos><gloss>a <b>x</b> tail</gloss></sense>"))
    with read_jmdict(path) as (_, entries):
        assert next(entries).senses[0].en == ("a x tail",)


def test_priority_is_union_and_rank_is_minimum_across_kanji_and_reading(parsed) -> None:
    entries = parsed[2]
    assert by_id(entries, 9000001).priority == ("news1", "nf03", "nf05")
    assert by_id(entries, 9000001).nf_rank == 3
    assert by_id(entries, 9000002).nf_rank == 2
    assert by_id(entries, 9000004).priority == ("spec1",)
    assert by_id(entries, 9000004).nf_rank is None


def test_sense_json_has_empty_korean_slot_and_omits_empty_fields(parsed) -> None:
    assert by_id(parsed[2], 9000003).senses_json() == [
        {"pos": ["n"], "en": ["smartphone"], "ko": [], "field": ["comp"]},
    ]
    assert by_id(parsed[2], 9000004).senses_json()[0]["en_types"] == ["expl"]


# 해시 ------------------------------------------------------------------------


def test_en_hash_tracks_glosses_types_and_usage_tags_only(parsed) -> None:
    entry = by_id(parsed[2], 9000002)
    metadata_only = replace(
        entry,
        headwords=("始る",),
        priority=(),
        senses=tuple(replace(s, pos=("n",), xref=("x",), info=("note",)) for s in entry.senses),
    )
    first = entry.senses[0]

    assert metadata_only.en_hash() == entry.en_hash()
    for changed in (
        replace(first, en=("to commence",)),
        replace(first, en_types=("lit", "")),
        replace(first, misc=("arch",)),
        replace(first, field=("Buddh",)),
        replace(first, stagk=("始る",)),
    ):
        assert replace(entry, senses=(changed, *entry.senses[1:])).en_hash() != entry.en_hash()
    assert entry.en_hash().startswith("v2:")


def test_source_hash_tracks_every_stored_field(parsed) -> None:
    entry = by_id(parsed[2], 9000002)
    assert replace(entry, priority=()).source_hash() != entry.source_hash()
    assert replace(entry, readings=("はじまる", "x")).source_hash() != entry.source_hash()
    pos_changed = replace(entry, senses=(replace(entry.senses[0], pos=("n",)), *entry.senses[1:]))
    assert pos_changed.source_hash() != entry.source_hash()
    assert replace(entry).source_hash() == entry.source_hash()


# 형식 오류는 조용히 넘기지 않는다 ------------------------------------------------


def test_rejects_undeclared_entity(tmp_path: Path) -> None:
    path = write(tmp_path, entry_xml("<sense><pos>&zzz;</pos><gloss>x</gloss></sense>"))
    with pytest.raises(ValueError, match="zzz"), read_jmdict(path) as (_, entries):
        list(entries)


def test_rejects_missing_or_non_numeric_ent_seq(tmp_path: Path) -> None:
    for seq in ("", "abc"):
        path = write(tmp_path, entry_xml("<r_ele><reb>て</reb></r_ele>", ent_seq=seq))
        with pytest.raises(ValueError, match="ent_seq"), read_jmdict(path) as (_, entries):
            list(entries)


def test_rejects_cdata_sections(tmp_path: Path) -> None:
    path = write(tmp_path, entry_xml("<sense><gloss><![CDATA[&n;]]></gloss></sense>"))
    with pytest.raises(ValueError, match="CDATA"), read_jmdict(path) as (_, entries):
        list(entries)


def test_rejects_file_without_jmdict_root(tmp_path: Path) -> None:
    path = write(tmp_path, "<!-- JMdict created: 2099-01-01 -->\n")
    with pytest.raises(ValueError, match="JMdict"), read_jmdict(path):
        pass


def test_rejects_runaway_entity_reference(tmp_path: Path) -> None:
    path = write(tmp_path, entry_xml("<sense><gloss>&" + "a" * 200 + "</gloss></sense>"))
    with pytest.raises(ValueError, match="엔티티"), read_jmdict(path) as (_, entries):
        list(entries)


def test_rejects_entity_reference_left_open_at_end_of_file(tmp_path: Path) -> None:
    path = write(tmp_path, entry_xml("<r_ele><reb>て</reb></r_ele>") + "&n")
    with pytest.raises((ValueError, SyntaxError)), read_jmdict(path) as (_, entries):
        list(entries)


def test_gives_up_on_oversized_prolog_without_root(tmp_path: Path) -> None:
    path = write(tmp_path, "<!-- " + "x" * (1 << 21) + " -->\n", prolog="")
    with pytest.raises(ValueError, match="JMdict"), read_jmdict(path):
        pass


# 읽기 방식 -------------------------------------------------------------------


def test_finds_root_on_the_same_line_as_the_doctype(tmp_path: Path) -> None:
    body = entry_xml("<sense><pos>&n;</pos><gloss>x</gloss></sense>")
    path = write(tmp_path, body, prolog='<!DOCTYPE JMdict [<!ENTITY n "noun">]>')
    with read_jmdict(path) as (meta, entries):
        assert meta.tags["n"] == "noun"
        assert next(entries).senses[0].pos == ("n",)


def test_tiny_read_chunks_give_identical_results(parsed) -> None:
    # 5자 단위로 읽으면 엔티티 참조·태그·루트 요소가 모두 청크 경계에서 잘린다
    with read_jmdict(FIXTURE, chunk_size=5) as (meta, entries):
        assert (meta.version, dict(meta.tags), list(entries)) == parsed


def test_reads_gzip_files(tmp_path: Path) -> None:
    gz_path = tmp_path / "sample.xml.gz"
    gz_path.write_bytes(gzip.compress(FIXTURE.read_bytes()))

    with read_jmdict(gz_path) as (meta, entries):
        assert meta.version == "2099-01-01"
        assert len(list(entries)) == 5
