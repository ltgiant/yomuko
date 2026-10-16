import type { Analysis, DictEntry, Sentence, Token } from '@yomuko/contracts';
import { normalizeKey } from './format';
import { type Dictionary, type DictionaryMatch, WORD_COST, type WordOption, isJapanese } from './lookup';

/**
 * 서버 분석 없이 본문을 `Analysis`로 만든다 (ADR-9, task L3). 일본어 글자가 이어진 구간마다
 * 사전에 있는 말로 자르는 방법 중 비용(lookup.ts WORD_COST 등)의 합이 가장 작은 것을 고른다.
 * 말 하나마다 비용이 들어 긴 말을 선호하되, 히라가나를 한자어의 읽기로만 맞추면 벌점이 붙어
 * 大臣になって는 になって(担う)가 아니라 に + なって로 나뉜다. 형태소 분석기가 아니므로 경계는
 * 사전에 있는 말 단위다. 서버 분석과 같은 형식이라 팝업·하이라이트·후리가나 코드를 그대로 쓴다.
 * LLM 풀이는 없다(glossStatus 'disabled').
 */

const LOCAL_ANALYSIS_ID = 'local';
// 사전에 없는 글자 하나의 비용. 아는 말 셋보다 비싸게 둬서 모르는 글자로 돌아가는 일을 줄인다
const UNKNOWN_COST = 3 * WORD_COST;
// 한자 한 글자로 끝난 말 바로 뒤가 히라가나면 오쿠리가나를 떼어 낸 것일 수 있다 (少|なくした)
const LONE_KANJI_COST = 3;

function isHiragana(char: string | undefined): boolean {
  const code = char?.codePointAt(0) ?? 0;
  return code >= 0x3041 && code <= 0x309f;
}

function isLoneKanji(word: string): boolean {
  const chars = [...word];
  return chars.length === 1 && /\p{Script=Han}/u.test(chars[0]!);
}

// JMdict 품사 코드 → 팝업이 아는 Sudachi 대분류. 앞쪽 코드부터 처음 맞는 것을 쓴다
const MAJOR_POS: readonly [RegExp, string][] = [
  [/^(n|n-adv|n-t|n-pr|num|exp)$/, '名詞'],
  [/^pn$/, '代名詞'],
  [/^(v1|v1-s|v5.*|vk|vs-i|vs-s|vz|vr|vn|v2.*|v4.*)$/, '動詞'],
  [/^(adj-i|adj-ix)$/, '形容詞'],
  [/^adj-na$/, '形状詞'],
  [/^adj-pn$/, '連体詞'],
  [/^adv(-to)?$/, '副詞'],
  [/^conj$/, '接続詞'],
  [/^int$/, '感動詞'],
  [/^prt$/, '助詞'],
  [/^(aux|aux-v|aux-adj|cop)$/, '助動詞'],
  [/^(pref|n-pref)$/, '接頭辞'],
  [/^(suf|n-suf|ctr)$/, '接尾辞'],
];

function majorPos(entry: DictEntry): string {
  for (const code of entry.senses.flatMap((sense) => sense.pos)) {
    const found = MAJOR_POS.find(([pattern]) => pattern.test(code));
    if (found) return found[1];
  }
  return '名詞';
}

function isAllKana(text: string): boolean {
  return [...text].every((char) => {
    const code = char.codePointAt(0)!;
    return code >= 0x3041 && code <= 0x30ff;
  });
}

function commonPrefixLength(a: string, b: string): number {
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k += 1;
  return k;
}

/** 来る의 활용형 읽기: 来ない·来い·来られる(こ), 来た·来ながら(き), 来れば(く) */
function kuruStem(tail: string): string {
  if (tail.startsWith('れば')) return 'く';
  return /^(な(い|かっ|く|けれ)|ず|ら|さ|よう|れる|い$)/.test(tail) ? 'こ' : 'き';
}

/**
 * 페이지에 쓰인 형태의 읽기. 사전형과 같은 어간 뒤에서 사전형 어미를 실제 어미로 바꾼다
 * (食べる たべる → 食べた たべた). 맞출 수 없으면 null.
 */
export function surfaceReading(surface: string, form: string, reading: string): string | null {
  const shared = commonPrefixLength(surface, form);
  const surfaceTail = surface.slice(shared);
  const formTail = form.slice(shared);
  if (form.endsWith('来る') && reading.endsWith('くる') && surface.startsWith(form.slice(0, -1))) {
    const tail = surface.slice(form.length - 1);
    return reading.slice(0, -2) + kuruStem(tail) + tail;
  }
  const kanaTail = normalizeKey(formTail);
  if (!reading.endsWith(kanaTail)) return null;
  return reading.slice(0, reading.length - kanaTail.length) + surfaceTail;
}

// 문장 나누기 (서버 tokenize.split_sentences와 같은 규칙)
const SENTENCE_ENDS = new Set(['。', '！', '？', '!', '?']);
const TRAILING_CLOSERS = new Set(['」', '』', '）', ')', '”', '’', '️', '⃣']);
const OPENERS = new Set(['「', '『', '（', '(']);
const CLOSERS = new Set(['」', '』', '）', ')']);
const ASCII_ALNUM = /[0-9A-Za-z]/;
const SPACE = /[\s　]/;

function isUrlLike(text: string, at: number): boolean {
  const char = text[at]!;
  return (
    (char === '!' || char === '?') &&
    ASCII_ALNUM.test(text[at - 1] ?? '') &&
    ASCII_ALNUM.test(text[at + 1] ?? '')
  );
}

export function splitSentences(text: string): Sentence[] {
  const spans: [number, number][] = [];
  let start = 0;
  let depth = 0;
  let k = 0;
  while (k < text.length) {
    const char = text[k]!;
    if (char === '\n') {
      spans.push([start, k]);
      start = k + 1;
      depth = 0;
      k += 1;
      continue;
    }
    if (OPENERS.has(char)) depth += 1;
    else if (CLOSERS.has(char)) depth = Math.max(0, depth - 1);
    if (SENTENCE_ENDS.has(char) && depth === 0 && !isUrlLike(text, k)) {
      let end = k + 1;
      while (end < text.length && SENTENCE_ENDS.has(text[end]!)) end += 1;
      while (end < text.length && TRAILING_CLOSERS.has(text[end]!)) end += 1;
      spans.push([start, end]);
      start = end;
      k = end;
      continue;
    }
    k += 1;
  }
  spans.push([start, text.length]);

  const sentences: Sentence[] = [];
  for (let [from, to] of spans) {
    while (from < to && SPACE.test(text[from]!)) from += 1;
    while (to > from && SPACE.test(text[to - 1]!)) to -= 1;
    if (from < to) sentences.push({ s: sentences.length, start: from, end: to });
  }
  return sentences;
}

type CharClass = 'space' | 'alnum' | 'symbol';

function classOf(char: string): CharClass {
  if (SPACE.test(char)) return 'space';
  return /[\p{L}\p{N}]/u.test(char) ? 'alnum' : 'symbol';
}

const NON_JAPANESE_POS: Record<CharClass, string> = {
  space: '空白',
  alnum: '名詞',
  symbol: '補助記号',
};

/** 일본어가 아닌 글자들은 같은 종류끼리 묶어 사전 없는 토큰 하나로 둔다 */
function otherRun(text: string, start: number): { end: number; pos: string } {
  const first = String.fromCodePoint(text.codePointAt(start)!);
  const kind = classOf(first);
  let end = start + first.length;
  while (end < text.length) {
    const char = String.fromCodePoint(text.codePointAt(end)!);
    if (isJapanese(char.codePointAt(0)!) || classOf(char) !== kind) break;
    end += char.length;
  }
  return { end, pos: NON_JAPANESE_POS[kind] };
}

interface Segment {
  readonly end: number;
  readonly option: WordOption | null;
}

/** 일본어 구간 [start, end)를 비용이 가장 작게 자른다 (같으면 앞 말이 긴 쪽) */
async function segmentRun(
  text: string,
  start: number,
  end: number,
  dictionary: Dictionary,
): Promise<Segment[]> {
  const size = end - start;
  // best[k]: 구간 앞 k 코드 유닛까지의 가장 싼 나눔 (마지막 말과 그 시작)
  const best: ({ cost: number; from: number; option: WordOption | null } | undefined)[] = [
    { cost: 0, from: -1, option: null },
  ];
  const offer = (to: number, cost: number, from: number, option: WordOption | null): void => {
    const extra =
      isLoneKanji(text.slice(start + from, start + to)) && isHiragana(text[start + to]) ? LONE_KANJI_COST : 0;
    const total = cost + extra;
    const current = best[to];
    // 같은 비용이면 마지막 말이 짧은 쪽(앞 말이 긴 쪽): 日本|の > 日|本の
    if (current === undefined || total < current.cost || (total === current.cost && from > current.from)) {
      best[to] = { cost: total, from, option };
    }
  };
  for (let k = 0; k < size; k += 1) {
    const here = best[k];
    if (here === undefined) continue; // 서로게이트 쌍 가운데
    const options = await dictionary.options(text.slice(start + k, end));
    for (const option of options) offer(k + option.length, here.cost + option.cost, k, option);
    const char = String.fromCodePoint(text.codePointAt(start + k)!);
    offer(k + char.length, here.cost + UNKNOWN_COST, k, null);
  }
  const segments: Segment[] = [];
  for (let k = size; k > 0; k = best[k]!.from) {
    segments.push({ end: start + k, option: best[k]!.option });
  }
  return segments.reverse();
}

export async function analyzeLocally(text: string, dictionary: Dictionary): Promise<Analysis> {
  const tokens: Token[] = [];
  const dict: Record<string, DictEntry> = {};
  const push = async (
    start: number,
    end: number,
    pos: string,
    matches: readonly DictionaryMatch[],
  ): Promise<void> => {
    const surface = text.slice(start, end);
    const top = matches[0];
    for (const match of matches) dict[String(match.id)] = match.entry;
    const reading =
      top === undefined || isAllKana(surface)
        ? surface
        : (surfaceReading(surface, top.dictionaryForm, top.entry.readings[0] ?? '') ?? surface);
    tokens.push({
      i: tokens.length,
      start,
      end,
      surface,
      lemma: top?.dictionaryForm ?? surface,
      reading,
      pos: [pos],
      dictIds: matches.map((match) => match.id),
      hanja: await dictionary.hanja(surface),
      parts: [],
    });
  };

  let position = 0;
  while (position < text.length) {
    const code = text.codePointAt(position)!;
    if (!isJapanese(code)) {
      const { end, pos } = otherRun(text, position);
      await push(position, end, pos, []);
      position = end;
      continue;
    }
    let runEnd = position;
    while (runEnd < text.length && isJapanese(text.codePointAt(runEnd)!)) {
      runEnd += String.fromCodePoint(text.codePointAt(runEnd)!).length;
    }
    for (const { end, option } of await segmentRun(text, position, runEnd, dictionary)) {
      const matches = option === null ? [] : await option.matches();
      const top = matches[0];
      await push(position, end, top ? majorPos(top.entry) : '名詞', matches);
      position = end;
    }
  }

  return {
    analysisId: LOCAL_ANALYSIS_ID,
    dict,
    gloss: null,
    glossStatus: 'disabled',
    sentences: splitSentences(text),
    tokens,
  };
}
