"""JMdict-ko 파일럿(task 1.3): 대상 고르기, 결과 저장, 모델 비교 검수 페이지."""

import html
import json
import random
from collections import Counter
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from pathlib import Path
from string import Template
from typing import IO, Any

import psycopg

from yomuko_worker.dictionary.translate import (
    MAX_TOKENS,
    PROMPT_SHA256,
    BatchOutcome,
    PilotEntry,
    PilotResult,
    SenseDecision,
    Translation,
    Usage,
    rule_hidden_reason,
)

_SELECT = """
SELECT id, headwords, readings, senses
FROM dict_entry
WHERE nf_rank <= %s
ORDER BY nf_rank, id
LIMIT %s
"""

_RAW_TEXT_LIMIT = 4000


def select_pilot_entries(
    conn: psycopg.Connection, max_nf_rank: int, limit: int | None = None
) -> list[PilotEntry]:
    """신문 빈도 순위(nf01 = 상위 500단어)가 높은 항목부터 고른다."""
    rows = conn.execute(_SELECT, (max_nf_rank, limit)).fetchall()
    return [
        PilotEntry(id=row[0], headwords=tuple(row[1]), readings=tuple(row[2]), senses=tuple(row[3]))
        for row in rows
    ]


class PilotWriter:
    """묶음이 끝날 때마다 결과를 바로 파일에 쓴다. 실행이 중간에 멈춰도 낸 비용만큼은 남는다."""

    def __init__(self, translations: IO[str], attempts: IO[str], entries: Sequence[PilotEntry]):
        self._translations = translations
        self._attempts = attempts
        self._entries = {entry.id: entry for entry in entries}

    def record(self, outcome: BatchOutcome) -> None:
        for entry_id, translation in outcome.translations.items():
            entry = self._entries[entry_id]
            record = {
                "id": entry.id,
                "headwords": list(entry.headwords),
                "readings": list(entry.readings),
                "en": [list(sense["en"]) for sense in entry.senses],
                "senses": [_decision_json(decision) for decision in translation.senses],
            }
            self._translations.write(json.dumps(record, ensure_ascii=False) + "\n")
        if outcome.failures:
            attempt = {
                "request_id": outcome.request_id,
                "stop_reason": outcome.stop_reason,
                "served_model": outcome.served_model,
                "error": outcome.error,
                "failures": {str(k): v for k, v in outcome.failures.items()},
                "raw_text": outcome.raw_text[:_RAW_TEXT_LIMIT],
            }
            self._attempts.write(json.dumps(attempt, ensure_ascii=False) + "\n")
        self._translations.flush()
        self._attempts.flush()


def _decision_json(decision: SenseDecision) -> dict[str, Any]:
    if decision.hidden is not None:
        return {"hidden": decision.hidden}
    return {"ko": list(decision.ko)}


def _decision_from_json(data: Mapping[str, Any]) -> SenseDecision:
    if "hidden" in data:
        return SenseDecision(hidden=data["hidden"])
    return SenseDecision(ko=tuple(data["ko"]))


@contextmanager
def open_pilot_writer(
    out_dir: Path, model: str, entries: Sequence[PilotEntry]
) -> Iterator[PilotWriter]:
    out_dir.mkdir(parents=True, exist_ok=True)
    with (
        (out_dir / f"{model}.jsonl").open("w", encoding="utf-8") as translations,
        (out_dir / f"{model}.failures.jsonl").open("w", encoding="utf-8") as attempts,
    ):
        yield PilotWriter(translations, attempts, entries)


def write_pilot_summary(
    out_dir: Path,
    result: PilotResult,
    entries: Sequence[PilotEntry],
    settings: Mapping[str, Any],
) -> dict[str, Any]:
    summary = {
        "model": result.model,
        **settings,
        "max_tokens": MAX_TOKENS,
        "prompt_sha256": PROMPT_SHA256,
        "entries": len(entries),
        "translated": len(result.translations),
        "failed": {str(k): v for k, v in result.failures.items()},
        "failure_reasons": dict(Counter(result.failures.values())),
        "senses_kept": sum(
            decision.hidden is None for t in result.translations.values() for decision in t.senses
        ),
        "hidden_reasons": dict(
            Counter(
                decision.hidden
                for t in result.translations.values()
                for decision in t.senses
                if decision.hidden is not None
            )
        ),
        "requests": result.requests,
        "refusals": result.refusals,
        "truncations": result.truncations,
        "errors": result.errors,
        "served_models": list(result.served_models),
        "request_ids": list(result.request_ids),
        "input_tokens": result.usage.input_tokens,
        "output_tokens": result.usage.output_tokens,
        "cost_usd": round(result.usage.cost_usd(result.model), 4),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / f"{result.model}.summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return summary


def load_pilot_result(run_dir: Path, model: str) -> PilotResult:
    """저장된 실행(<model>.jsonl + <model>.summary.json)을 다시 읽는다. API를 다시 부르지 않는다."""
    summary = json.loads((run_dir / f"{model}.summary.json").read_text(encoding="utf-8"))
    translations: dict[int, Translation] = {}
    with (run_dir / f"{model}.jsonl").open(encoding="utf-8") as jsonl:
        for line in jsonl:
            record = json.loads(line)
            senses = tuple(_decision_from_json(data) for data in record["senses"])
            translations[record["id"]] = Translation(id=record["id"], senses=senses)
    return PilotResult(
        model=model,
        translations=translations,
        failures={int(k): v for k, v in summary["failed"].items()},
        usage=Usage(summary["input_tokens"], summary["output_tokens"]),
        requests=summary["requests"],
        refusals=summary["refusals"],
        truncations=summary["truncations"],
        errors=summary["errors"],
        served_models=tuple(summary["served_models"]),
        request_ids=tuple(summary["request_ids"]),
    )


def write_review_page(
    out_dir: Path,
    entries: Sequence[PilotEntry],
    results: Sequence[PilotResult],
    sample_size: int = 100,
    seed: int = 14,
) -> Path:
    """무작위 표본을 모델 이름을 가린 채(A, B …, 행마다 순서 무작위) 나란히 보여주는 HTML.

    한 모델이 실패한 항목도 빼지 않는다. 행마다 판정(A·B·비슷·둘 다 틀림)을 고르면
    모델별로 집계해 복사할 수 있다(선택은 브라우저 localStorage에만 남는다).
    정답표는 페이지 맨 아래 접힌 영역에 둔다.
    """
    rng = random.Random(seed)
    sample = sorted(rng.sample(list(entries), min(sample_size, len(entries))), key=lambda e: e.id)
    labels = [chr(ord("A") + i) for i in range(len(results))]

    rows: list[str] = []
    key: list[str] = []
    for index, entry in enumerate(sample, 1):
        positions = list(range(len(results)))
        rng.shuffle(positions)
        order = [results[position] for position in positions]
        rows.append(_review_row(index, entry, order, positions, labels))
        key.append(
            f"<li>{index}: "
            + ", ".join(
                f"{label} = {html.escape(r.model)}" for label, r in zip(labels, order, strict=True)
            )
            + "</li>"
        )

    page = _REVIEW_TEMPLATE.substitute(
        count=len(sample),
        total=len(entries),
        stats="".join(_stats_row(result, len(entries)) for result in results),
        header="".join(f"<th>{label}</th>" for label in labels),
        rows="\n".join(rows),
        key="\n".join(key),
        # </script>로 끝나지 않게 "</"를 이스케이프한다
        models=json.dumps([r.model for r in results]).replace("</", "<\\/"),
        script=_REVIEW_SCRIPT,
    )
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / "review.html"
    path.write_text(page, encoding="utf-8")
    return path


def _stats_row(result: PilotResult, total: int) -> str:
    return (
        f"<tr><td>{html.escape(result.model)}</td><td>{len(result.translations)}/{total}</td>"
        f"<td>{len(result.failures)}</td><td>${result.usage.cost_usd(result.model):.2f}</td></tr>"
    )


def _review_row(
    index: int,
    entry: PilotEntry,
    results: Sequence[PilotResult],
    positions: Sequence[int],
    labels: Sequence[str],
) -> str:
    word = html.escape(" · ".join(entry.headwords or entry.readings))
    reading = html.escape(" · ".join(entry.readings))
    english = "".join(_english_item(sense) for sense in entry.senses)
    # A, B … 열이 모델 목록의 몇 번째인지만 남긴다 (표에는 모델 이름을 넣지 않는다)
    order = ",".join(str(position) for position in positions)
    return (
        f'<tr data-row="{index}" data-order="{order}"><td class=num>{index}</td>'
        f"<td><b>{word}</b><br><small>{reading}</small></td>"
        f"<td><ol>{english}</ol></td>{''.join(_answer_cell(entry, r) for r in results)}"
        f"<td class=pick>{_pick_inputs(index, labels)}</td></tr>"
    )


def _pick_inputs(index: int, labels: Sequence[str]) -> str:
    choices = [(label, label) for label in labels] + [
        ("same", "비슷"),
        ("both_wrong", "둘 다 틀림"),
    ]
    return "".join(
        f'<label><input type="radio" name="pick-{index}" value="{value}"> {text}</label>'
        for value, text in choices
    )


_TAG_FIELDS = ("misc", "field", "dial", "stagk", "stagr")


def _english_item(sense: Mapping[str, Any]) -> str:
    tags = "".join(
        f"<span class=tag>{html.escape(tag)}</span>"
        for name in _TAG_FIELDS
        for tag in sense.get(name) or ()
    )
    rule = rule_hidden_reason(sense)
    css = " class=rule" if rule else ""
    return (
        f"<li{css}><span class=pos>{html.escape(' '.join(sense['pos']))}</span> "
        f"{html.escape('; '.join(sense['en']))} {tags}</li>"
    )


def _answer_cell(entry: PilotEntry, result: PilotResult) -> str:
    translation = result.translations.get(entry.id)
    if translation is None:
        reason = html.escape(result.failures.get(entry.id, "missing"))
        return f"<td class=failed>실패 ({reason})</td>"
    items = "".join(_decision_item(decision) for decision in translation.senses)
    return f"<td><ol>{items}</ol></td>"


def _decision_item(decision: SenseDecision) -> str:
    if decision.hidden is None:
        return f"<li>{html.escape(', '.join(decision.ko))}</li>"
    if decision.hidden.startswith("rule:"):
        return "<li class=rule>—</li>"
    return f"<li class=hidden>숨김: {html.escape(decision.hidden)}</li>"


_REVIEW_TEMPLATE = Template("""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>JMdict-ko 파일럿 검수</title>
<style>
  :root { color-scheme: light dark; --bg: #fff; --fg: #222; --muted: #777; --line: #ddd;
          --head: #f3f3f3; --fail: #b00020; --tally: #fffbe6; --tally-line: #e6d98c; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #161616; --fg: #e8e8e8; --muted: #9a9a9a; --line: #3a3a3a;
            --head: #242424; --fail: #ff8a8a; --tally: #2b2715; --tally-line: #6b5f2a; }
  }
  body { font-family: system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif; margin: 24px;
         background: var(--bg); color: var(--fg); }
  table { border-collapse: collapse; }
  #review { width: 100%; }
  th, td { border: 1px solid var(--line); padding: 6px 8px; vertical-align: top; font-size: 14px; }
  th { background: var(--head); }
  #review th { position: sticky; top: 0; }
  ol { margin: 0; padding-left: 18px; }
  .num, .pos, small { color: var(--muted); }
  .num { text-align: right; }
  .pos { font-size: 12px; }
  .failed { color: var(--fail); }
  .hidden { color: var(--muted); font-style: italic; }
  .rule { color: var(--muted); text-decoration: line-through; }
  .tag { display: inline-block; font-size: 11px; padding: 0 4px; margin-left: 2px;
         border: 1px solid var(--line); border-radius: 3px; color: var(--muted); }
  .pick label { display: block; white-space: nowrap; }
  #tally { position: sticky; bottom: 0; background: var(--tally);
           border: 1px solid var(--tally-line); padding: 8px 12px; margin-top: 12px; }
</style>
</head>
<body>
<h1>JMdict-ko 파일럿 검수</h1>
<table>
<thead><tr><th>모델</th><th>번역</th><th>실패</th><th>비용</th></tr></thead>
<tbody>$stats</tbody>
</table>
<p>전체 ${total}개 중 무작위 ${count}개. 모델 이름은 가렸고 행마다 A·B 순서가 다르다.
sense 번호는 영어 뜻 번호와 같다. 회색 배지는 JMdict 태그, 줄 그은 sense는 규칙으로 숨긴 것
(고어·폐어·드문 뜻), "숨김: 사유"는 모델이 학습자에게 불필요하다고 판단한 것이다.
숨김 판단이 맞았는지도 함께 봐 달라. 행마다 판정을 고르면 아래에 집계된다.</p>
<table id="review">
<thead><tr><th>#</th><th>표제어</th><th>영어 뜻 (JMdict)</th>${header}<th>판정</th></tr></thead>
<tbody>
$rows
</tbody>
</table>
<div id="tally"><span id="summary">아직 판정이 없다.</span>
<button type="button" id="copy-summary">집계 복사</button></div>
<details>
<summary>정답표 (검수를 마친 뒤 열기)</summary>
<ul>
$key
</ul>
</details>
<script type="application/json" id="models">$models</script>
<script>
$script
</script>
</body>
</html>
""")

# 판정을 모델 이름으로 되돌려 집계한다. 선택은 이 브라우저의 localStorage에만 남긴다.
_REVIEW_SCRIPT = """
(function () {
  var storageKey = "jmdict-ko-review:" + location.pathname;
  var rows = Array.prototype.slice.call(document.querySelectorAll("tr[data-row]"));
  var models = JSON.parse(document.getElementById("models").textContent);

  function load() {
    try { return JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch (e) { return {}; }
  }
  function save(picks) {
    try { localStorage.setItem(storageKey, JSON.stringify(picks)); } catch (e) { /* 저장 불가 */ }
  }
  function summarize(picks) {
    var wins = {}, same = 0, wrong = [], done = 0;
    rows.forEach(function (row) {
      var pick = picks[row.dataset.row];
      if (!pick) { return; }
      done += 1;
      var order = row.dataset.order.split(",").map(Number);
      var column = pick.charCodeAt(0) - 65;
      if (pick === "same") { same += 1; }
      else if (pick === "both_wrong") { wrong.push(row.dataset.row); }
      else if (column >= 0 && column < order.length) {
        var model = models[order[column]];
        wins[model] = (wins[model] || 0) + 1;
      }
    });
    var parts = Object.keys(wins).sort().map(function (m) { return m + " 우세 " + wins[m]; });
    return "검수 " + done + "/" + rows.length + "개: " +
      (parts.length ? parts.join(", ") + ", " : "") + "비슷 " + same +
      ", 둘 다 틀림 " + wrong.length + (wrong.length ? " (행 " + wrong.join(", ") + ")" : "");
  }
  function render(picks) {
    document.getElementById("summary").textContent = summarize(picks);
  }

  var picks = load();
  rows.forEach(function (row) {
    var saved = picks[row.dataset.row];
    row.querySelectorAll("input[type=radio]").forEach(function (input) {
      if (input.value === saved) { input.checked = true; }
      input.addEventListener("change", function () {
        picks[row.dataset.row] = input.value;
        save(picks);
        render(picks);
      });
    });
  });
  render(picks);

  document.getElementById("copy-summary").addEventListener("click", function () {
    var text = document.getElementById("summary").textContent;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(function () { window.prompt("복사하세요", text); });
    } else {
      window.prompt("복사하세요", text);
    }
  });
})();
"""
