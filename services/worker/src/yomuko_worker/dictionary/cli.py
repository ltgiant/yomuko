"""사전 데이터 배치 명령.

- `yomuko-dict load-jmdict <JMdict_e.gz>`: JMdict를 dict_entry에 적재
- `yomuko-dict load-unihan <Unihan.zip>`: Unihan 한자 읽기(kHangul)를 hanja_reading에 적재
- `yomuko-dict pilot-ko`: 빈도 상위 항목을 모델별로 한국어화하고 비교 검수 페이지를 만든다
  (DB에는 쓰지 않음)
- `yomuko-dict pack [--out DIR]`: 확장에 넣을 사전 팩을 만든다 (ADR-9, DB에는 쓰지 않음)
"""

import argparse
import functools
import json
import logging
import sys
import time
import zlib
from datetime import UTC, datetime
from pathlib import Path
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

import anthropic
import psycopg

from yomuko_worker.config import DatabaseSettings, load_or_exit
from yomuko_worker.dictionary.jmdict import read_jmdict
from yomuko_worker.dictionary.jmdict_ko import collect_batches, submit_batch
from yomuko_worker.dictionary.load import LoadStats, upsert_entries
from yomuko_worker.dictionary.load_hanja import HanjaLoadStats, upsert_hanja
from yomuko_worker.dictionary.pack import (
    build_pack,
    fetch_hanja,
    fetch_rows,
    fetch_source_ver,
    write_pack,
)
from yomuko_worker.dictionary.pilot import (
    load_pilot_result,
    open_pilot_writer,
    select_pilot_entries,
    write_pilot_summary,
    write_review_page,
)
from yomuko_worker.dictionary.translate import (
    MODEL_PRICES,
    MessagesClient,
    PilotEntry,
    PilotResult,
    run_pilot,
    translate_batch,
)
from yomuko_worker.dictionary.unihan import read_unihan

logger = logging.getLogger("yomuko_worker.dictionary")

# 테스트에서 가짜 클라이언트로 바꿔 끼운다. 자격 증명은 SDK가 환경(ANTHROPIC_API_KEY 등)에서 찾는다.
# 429·5xx는 SDK가 지수 백오프로 다시 시도한다. 응답 없는 연결을 오래 붙잡지 않도록
# 기본 타임아웃(10분)보다 짧게 둔다
_make_client = functools.partial(
    anthropic.Anthropic, max_retries=5, timeout=anthropic.Timeout(300.0, connect=15.0)
)

# 실행 위치와 상관없이 git에서 제외된 services/worker/data/ 아래에 쓴다
_DEFAULT_PILOT_DIR = Path(__file__).resolve().parents[3] / "data" / "pilot"
# 확장 빌드가 public/ 아래를 그대로 복사한다. git에서는 제외한다
_DEFAULT_PACK_DIR = Path(__file__).resolve().parents[5] / "apps" / "extension" / "public" / "dict"
_CREDENTIALS_HINT = "Anthropic API 인증 실패. .env의 ANTHROPIC_API_KEY를 확인하세요"


def main(argv: list[str] | None = None) -> None:
    args = _parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    settings = load_or_exit(DatabaseSettings)
    dsn = settings.database_url.get_secret_value()
    if args.command == "load-jmdict":
        _load_jmdict_command(args.path, dsn)
    elif args.command == "load-unihan":
        _load_unihan_command(args.path, dsn)
    elif args.command == "pilot-review":
        _pilot_review_command(args.run_dir, dsn)
    elif args.command == "ko-submit":
        _ko_submit_command(args, dsn)
    elif args.command == "ko-status":
        _ko_status_command(dsn)
    elif args.command == "ko-collect":
        _ko_collect_command(args, dsn)
    elif args.command == "pack":
        _pack_command(args.out, dsn)
    else:
        _pilot_command(args, dsn)


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="yomuko-dict", description="사전 데이터 배치 명령")
    commands = parser.add_subparsers(dest="command", required=True)

    load = commands.add_parser("load-jmdict", help="JMdict XML(.xml 또는 .gz)을 dict_entry에 적재")
    load.add_argument("path", type=Path)

    unihan = commands.add_parser(
        "load-unihan", help="Unihan.zip의 한자 한국어 읽기(kHangul)를 hanja_reading에 적재"
    )
    unihan.add_argument("path", type=Path)

    pilot = commands.add_parser(
        "pilot-ko", help="빈도 상위 항목 한국어화 모델 비교 (DB에 쓰지 않음)"
    )
    pilot.add_argument(
        "--models",
        nargs="+",
        choices=sorted(MODEL_PRICES),
        default=["claude-sonnet-5-5", "claude-haiku-5-5"],
    )
    pilot.add_argument(
        "--max-nf-rank", type=int, default=2, help="nf02까지 = 신문 빈도 상위 1,000단어"
    )
    pilot.add_argument("--limit", type=_positive_int, default=None, help="스모크 테스트용 항목 수")
    pilot.add_argument("--effort", choices=["low", "medium", "high"], default="medium")
    pilot.add_argument("--batch-size", type=_positive_int, default=50)
    pilot.add_argument("--workers", type=_positive_int, default=4)
    pilot.add_argument("--out", type=Path, default=_DEFAULT_PILOT_DIR)

    review = commands.add_parser(
        "pilot-review", help="저장된 파일럿 실행으로 검수 페이지를 다시 만든다"
    )
    review.add_argument("run_dir", type=Path)

    submit = commands.add_parser("ko-submit", help="JMdict-ko: pending 항목을 Message Batch로 제출")
    submit.add_argument("--model", choices=sorted(MODEL_PRICES), default="claude-haiku-5-5")
    submit.add_argument("--effort", choices=["low", "medium", "high"], default="medium")
    submit.add_argument("--limit", type=_positive_int, default=None)
    submit.add_argument("--batch-size", type=_positive_int, default=50)

    commands.add_parser("ko-status", help="JMdict-ko: 수거하지 않은 배치의 진행 상황")

    collect = commands.add_parser("ko-collect", help="JMdict-ko: 끝난 배치를 수거해 DB에 쓴다")
    collect.add_argument("--wait", action="store_true", help="모든 배치가 끝날 때까지 기다린다")
    collect.add_argument("--poll-seconds", type=_positive_int, default=60)

    pack = commands.add_parser("pack", help="확장에 넣을 사전 팩을 만든다 (DB에 쓰지 않음)")
    pack.add_argument("--out", type=Path, default=_DEFAULT_PACK_DIR)
    return parser.parse_args(argv)


def _positive_int(value: str) -> int:
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("1 이상이어야 합니다")
    return number


# pack ------------------------------------------------------------------------


def _pack_command(out: Path, dsn: str) -> None:
    started = time.monotonic()
    with psycopg.connect(dsn) as conn:
        pack = build_pack(fetch_rows(conn), fetch_hanja(conn), source_ver=fetch_source_ver(conn))
    write_pack(pack, out)
    logger.info(
        "사전 팩: 항목 %d, 키 %d, 한자 %d → %s (%.1fs)",
        pack.meta["entries"],
        pack.meta["keys"],
        len(pack.hanja),
        out,
        time.monotonic() - started,
    )


# load-jmdict -----------------------------------------------------------------


def _load_jmdict_command(path: Path, dsn: str) -> None:
    if not path.is_file():
        _fail("파일이 없습니다: %s", path)
    try:
        stats, version = _load_jmdict(path, dsn)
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


# load-unihan -----------------------------------------------------------------

# zipfile은 지원하지 않는 압축 방식에 NotImplementedError, 암호화된 멤버에 RuntimeError를 낸다
_UNIHAN_READ_ERRORS = (
    ValueError,
    EOFError,
    BadZipFile,
    zlib.error,
    OSError,
    NotImplementedError,
    RuntimeError,
)


def _load_unihan_command(path: Path, dsn: str) -> None:
    if not path.is_file():
        _fail("파일이 없습니다: %s", path)
    try:
        stats, version = _load_unihan(path, dsn)
    except psycopg.Error as exc:
        # libpq 오류 메시지에 연결 문자열 일부가 섞일 수 있어 종류만 남긴다
        _fail("DB 오류로 적재하지 못했습니다 (%s). 변경 사항은 롤백했습니다", type(exc).__name__)
    except _UNIHAN_READ_ERRORS as exc:
        _fail("Unihan을 읽지 못했습니다: %s", exc)
    logger.info(
        "%s 적재: 전체 %d(이형자에서 빌림 %d), 신규 %d, 변경 %d, 원본에 없어 삭제 %d",
        version,
        stats.total,
        stats.from_variants,
        stats.inserted,
        stats.updated,
        stats.deleted,
    )


def _load_unihan(path: Path, dsn: str) -> tuple[HanjaLoadStats, str]:
    with read_unihan(path) as (meta, entries):
        if meta.version is None:
            _fail("Unihan 버전 머리말(# Date:, # Unicode Version)이 없습니다: %s", path)
        # 파일을 끝까지 읽고 검사한 뒤에 DB에 연결한다. 읽기 오류는 DB를 건드리지 않는다
        rows = list(entries)
    if not rows:
        _fail("kHangul 읽기가 하나도 없습니다: %s", path)
    with psycopg.connect(dsn) as conn:
        stats = upsert_hanja(conn, rows, source_ver=meta.version)
        conn.commit()
    return stats, meta.version


# pilot-ko --------------------------------------------------------------------


def _pilot_command(args: argparse.Namespace, dsn: str) -> None:
    try:
        with psycopg.connect(dsn) as conn:
            entries = select_pilot_entries(conn, args.max_nf_rank, args.limit)
    except psycopg.Error as exc:
        _fail("DB 오류로 파일럿 대상을 읽지 못했습니다 (%s)", type(exc).__name__)
    if not entries:
        _fail("파일럿 대상이 없습니다. 먼저 load-jmdict로 사전을 적재하세요")

    client = _make_client()
    for model in args.models:
        _preflight(client, model, args.effort, entries[0])

    run_dir = args.out / datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    settings = {
        "effort": args.effort,
        "batch_size": args.batch_size,
        "workers": args.workers,
        "max_nf_rank": args.max_nf_rank,
        "limit": args.limit,
    }
    results = [_run_model(client, model, args, entries, run_dir, settings) for model in args.models]
    page = write_review_page(run_dir, entries, results)
    logger.info("검수 페이지: %s", page)


def _preflight(client: MessagesClient, model: str, effort: str, entry: PilotEntry) -> None:
    """본 실행 전에 항목 하나로 모델·파라미터·키를 확인한다. 잘못된 설정은 몇 초 안에 드러난다."""
    try:
        outcome = translate_batch(client, model, effort, [entry])
    except (anthropic.AuthenticationError, anthropic.PermissionDeniedError):
        _fail(_CREDENTIALS_HINT)
    except TypeError as exc:
        # 자격 증명을 하나도 찾지 못하면 SDK는 요청 시점에 TypeError를 낸다
        if "auth" not in str(exc).lower():
            raise
        _fail(_CREDENTIALS_HINT)
    if outcome.error is not None:
        _fail("%s 사전 점검 실패: %s (request_id=%s)", model, outcome.error, outcome.request_id)
    if outcome.served_model != model:
        logger.warning("%s 요청에 %s가 응답했습니다", model, outcome.served_model)
    logger.info(
        "%s 사전 점검 통과 (stop_reason=%s, 비용 약 $%.4f)",
        model,
        outcome.stop_reason,
        outcome.usage.cost_usd(model),
    )


def _run_model(
    client: MessagesClient,
    model: str,
    args: argparse.Namespace,
    entries: list[PilotEntry],
    run_dir: Path,
    settings: dict[str, object],
) -> PilotResult:
    logger.info("%s: %d개 항목 번역 시작 (effort=%s)", model, len(entries), args.effort)
    with open_pilot_writer(run_dir, model, entries) as writer:
        try:
            result = run_pilot(
                client,
                model,
                args.effort,
                entries,
                batch_size=args.batch_size,
                workers=args.workers,
                on_outcome=writer.record,
            )
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError):
            _fail(_CREDENTIALS_HINT)
    summary = write_pilot_summary(run_dir, result, entries, settings)
    logger.info(
        "%s: 번역 %d/%d, 실패 %d %s, 거절 %d, 잘림 %d, 오류 %d, 요청 %d, 비용 약 $%.2f",
        model,
        summary["translated"],
        summary["entries"],
        len(result.failures),
        summary["failure_reasons"],
        result.refusals,
        result.truncations,
        result.errors,
        result.requests,
        summary["cost_usd"],
    )
    if any(served != model for served in result.served_models):
        logger.warning("%s 요청에 다른 모델이 응답했습니다: %s", model, result.served_models)
    return result


def _pilot_review_command(run_dir: Path, dsn: str) -> None:
    summaries = sorted(run_dir.glob("*.summary.json"))
    if not summaries:
        _fail("파일럿 결과가 없습니다: %s", run_dir)
    models = [path.name.removesuffix(".summary.json") for path in summaries]
    settings = json.loads(summaries[0].read_text(encoding="utf-8"))
    try:
        with psycopg.connect(dsn) as conn:
            entries = select_pilot_entries(
                conn, settings.get("max_nf_rank", 2), settings.get("limit")
            )
    except psycopg.Error as exc:
        _fail("DB 오류로 파일럿 대상을 읽지 못했습니다 (%s)", type(exc).__name__)
    results = [load_pilot_result(run_dir, model) for model in models]
    page = write_review_page(run_dir, entries, results)
    logger.info("검수 페이지: %s", page)


# ko-submit / ko-status / ko-collect -------------------------------------------


def _ko_submit_command(args: argparse.Namespace, dsn: str) -> None:
    client = _make_client()
    try:
        with psycopg.connect(dsn) as conn:
            stats = submit_batch(
                conn,
                client,
                args.model,
                args.effort,
                limit=args.limit,
                batch_size=args.batch_size,
                preflight=lambda entry: _preflight(client, args.model, args.effort, entry),
            )
            conn.commit()
    except psycopg.Error as exc:
        _fail("DB 오류로 제출하지 못했습니다 (%s). 변경 사항은 롤백했습니다", type(exc).__name__)
    except (anthropic.AuthenticationError, anthropic.PermissionDeniedError):
        _fail(_CREDENTIALS_HINT)
    if stats.provider_batch_id is None:
        logger.info("제출할 항목이 없습니다 (규칙만으로 끝낸 항목 %d)", stats.rule_only)
        return
    logger.info(
        "배치 %s 제출: 요청 %d, 항목 %d (규칙만으로 끝낸 항목 %d)",
        stats.provider_batch_id,
        stats.requests,
        stats.entries,
        stats.rule_only,
    )


def _ko_status_command(dsn: str) -> None:
    client = _make_client()
    with psycopg.connect(dsn) as conn:
        rows = conn.execute(
            "SELECT provider_batch_id, entry_count, submitted_at FROM dict_translation_batch"
            " WHERE status = 'submitted' ORDER BY id"
        ).fetchall()
    if not rows:
        logger.info("수거할 배치가 없습니다")
    for provider_batch_id, entry_count, submitted_at in rows:
        batch = client.messages.batches.retrieve(provider_batch_id)
        counts = batch.request_counts
        logger.info(
            "%s (항목 %d, 제출 %s): %s, 처리 중 %d, 성공 %d, 오류 %d, 만료 %d",
            provider_batch_id,
            entry_count,
            submitted_at.isoformat(timespec="minutes"),
            batch.processing_status,
            counts.processing,
            counts.succeeded,
            counts.errored,
            counts.expired,
        )


def _ko_collect_command(args: argparse.Namespace, dsn: str) -> None:
    client = _make_client()
    while True:
        try:
            with psycopg.connect(dsn) as conn:
                results = collect_batches(conn, client)
                conn.commit()
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError):
            _fail(_CREDENTIALS_HINT)
        except anthropic.APIError as exc:
            # 수거는 한 트랜잭션이라 중간에 끊겨도 DB는 그대로다. 결과는 29일간 다시 받을 수 있다
            if not (args.wait and _is_transient(exc)):
                _fail("배치 결과를 받지 못했습니다 (%s). 변경 사항은 롤백했습니다", _describe(exc))
            logger.warning(
                "배치 결과를 받지 못했습니다 (%s). %d초 뒤 다시 시도합니다",
                _describe(exc),
                args.poll_seconds,
            )
            _sleep(args.poll_seconds)
            continue
        except psycopg.Error as exc:
            _fail(
                "DB 오류로 수거하지 못했습니다 (%s). 변경 사항은 롤백했습니다", type(exc).__name__
            )
        for stats in results:
            if not stats.ended:
                logger.info("%s: 아직 처리 중", stats.provider_batch_id)
                continue
            logger.info(
                "%s 수거: 번역 %d, 실패 %d %s, 원문 변경으로 건너뜀 %d, 비용 약 $%.2f",
                stats.provider_batch_id,
                stats.translated,
                stats.failed,
                stats.failure_reasons,
                stats.stale,
                stats.cost_usd,
            )
        if not args.wait or all(stats.ended for stats in results):
            return
        _sleep(args.poll_seconds)


def _is_transient(exc: anthropic.APIError) -> bool:
    """연결 끊김·타임아웃·429·5xx는 잠시 뒤 다시 시도할 만하다."""
    if isinstance(exc, anthropic.APIConnectionError):
        return True
    return isinstance(exc, anthropic.APIStatusError) and (
        exc.status_code == 429 or exc.status_code >= 500
    )


def _describe(exc: anthropic.APIError) -> str:
    if isinstance(exc, anthropic.APIStatusError):
        return f"{type(exc).__name__} {exc.status_code}"
    return type(exc).__name__


_sleep = time.sleep


def _fail(message: str, *args: object) -> None:
    logger.error(message, *args)
    sys.exit(1)
