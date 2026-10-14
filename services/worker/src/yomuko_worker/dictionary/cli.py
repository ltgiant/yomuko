"""사전 데이터 배치 명령: `yomuko-dict load-jmdict <JMdict_e.gz>`."""

import argparse
import logging
import sys
from pathlib import Path
from xml.etree.ElementTree import ParseError

import psycopg

from yomuko_worker.config import DatabaseSettings, load_or_exit
from yomuko_worker.dictionary.jmdict import read_jmdict
from yomuko_worker.dictionary.load import LoadStats, upsert_entries

logger = logging.getLogger("yomuko_worker.dictionary")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="yomuko-dict", description="사전 데이터 적재")
    commands = parser.add_subparsers(dest="command", required=True)
    load = commands.add_parser("load-jmdict", help="JMdict XML(.xml 또는 .gz)을 dict_entry에 적재")
    load.add_argument("path", type=Path)
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    settings = load_or_exit(DatabaseSettings)
    if not args.path.is_file():
        _fail("파일이 없습니다: %s", args.path)

    try:
        stats, version = _load_jmdict(args.path, settings.database_url.get_secret_value())
    except psycopg.Error as exc:
        # libpq 오류 메시지에 연결 문자열 일부가 섞일 수 있어 종류만 남긴다
        _fail("DB 오류로 적재하지 못했습니다 (%s). 변경 사항은 롤백했습니다", type(exc).__name__)
    except (ValueError, EOFError, ParseError, OSError) as exc:
        _fail("JMdict를 읽지 못했습니다: %s. 변경 사항은 롤백했습니다", exc)

    logger.info(
        "JMdict %s 적재: 전체 %d, 신규 %d, 변경 %d, 번역 초기화 %d(검수본 %d), 원본에서 사라짐 %d",
        version,
        stats.total,
        stats.inserted,
        stats.updated,
        stats.ko_reset,
        stats.reviewed_reset,
        stats.stale,
    )


def _load_jmdict(path: Path, dsn: str) -> tuple[LoadStats, str]:
    with read_jmdict(path) as (meta, entries):
        if meta.version is None:
            _fail("JMdict 버전 주석(<!-- JMdict created: … -->)이 없습니다: %s", path)
        with psycopg.connect(dsn) as conn:
            stats = upsert_entries(conn, entries, source_ver=meta.version)
            conn.commit()
    return stats, meta.version


def _fail(message: str, *args: object) -> None:
    logger.error(message, *args)
    sys.exit(1)
