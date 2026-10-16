import type { DictEntry, Hanja } from '@yomuko/contracts';
import { type Reason, WORD_TYPES, deinflect } from './deinflect';
import {
  type BodyShard,
  FLAGS,
  type HanjaTable,
  type IndexShard,
  bodyBucket,
  decodeIndexValue,
  indexBucket,
  normalizeKey,
} from './format';

/**
 * 로컬 사전 조회 (ADR-9, task L2). 글의 앞부분에서 사전에 있는 가장 긴 말을 찾는다.
 *
 * 앞에서부터 잘라 낸 글(최대 MAX_LENGTH자)마다 활용형을 되돌려 색인을 찾고, 가장 긴 일치의 후보에
 * 순위를 매긴다. 서버(services/worker analysis/lookup.py)는 형태소 분석기의 품사·읽기로 고르지만
 * 여기서는 그것이 없으므로 다음 순서로 고른다: 흔한 가나 동사의 대표 항목 > 가나로 쓴 글이면 보통
 * 가나로 쓰는 항목 > 짧은 히라가나는 조사·조동사 > 접사뿐인 항목은 뒤로 > 그 글자가 주 표기인 항목 >
 * 우선순위 등급 > 덜 활용된 것 > 신문 빈도. 앞의 둘은 색인 플래그로, 나머지 본문 규칙은 상위
 * RERANK개의 본문을 읽어 매긴다.
 */

export interface PackSource {
  index(bucket: number): Promise<IndexShard>;
  body(bucket: number): Promise<BodyShard>;
  hanja(): Promise<HanjaTable>;
}

export interface DictionaryMatch {
  readonly id: number;
  /** 일치한 글의 길이 (UTF-16 코드 유닛) */
  readonly length: number;
  /** 활용을 되돌린 사전형 (페이지에 쓰인 글자 그대로, 예: 食べた → 食べる) */
  readonly dictionaryForm: string;
  readonly reasons: readonly Reason[];
  readonly entry: DictEntry;
}

export interface Dictionary {
  /** 글 앞부분의 가장 긴 일치 후보들 (흔한 것부터, 최대 MAX_MATCHES). 없으면 빈 배열 */
  lookup(text: string): Promise<DictionaryMatch[]>;
  /** 글에 나오는 한자의 한국 한자음 (나온 순서, 음을 모르는 글자는 뺀다) */
  hanja(text: string): Promise<Hanja[]>;
}

export const MAX_LENGTH = 16;
export const MAX_MATCHES = 3; // 팝업이 보여주는 항목 수 (popup/model.ts MAX_ENTRIES)
// 본문을 읽어 다시 순위를 매길 후보 수
const RERANK = 12;
// 이 길이 이하의 히라가나는 조사·조동사로 먼저 읽는다 (の, は, で, から)
const SHORT_KANA = 2;
const FUNCTION_POS = /^(prt|aux|aux-v|aux-adj|cop|conj)$/;
const AFFIX_POS = /^(suf|pref|n-suf|n-pref|ctr)$/;

// 가나로 쓰는 흔한 동사의 대표 항목 (서버 lookup.py _PREFERRED_KANA_VERBS와 같다)
const PREFERRED_KANA_VERBS: Readonly<Record<string, string>> = {
  いる: '居る',
  なる: '成る',
  ある: '有る',
  いく: '行く',
  くる: '来る',
  いう: '言う',
  みる: '見る',
  できる: '出来る',
  おく: '置く',
  もらう: '貰う',
  くれる: '呉れる',
  しまう: '仕舞う',
};

// 한자로 쓴 대표 동사도 같은 동사의 다른 항목보다 앞에 둔다 (行った: 行く > 行う)
const PREFERRED_SPELLINGS = new Set(Object.values(PREFERRED_KANA_VERBS));

function isKana(code: number): boolean {
  return code >= 0x3041 && code <= 0x30ff && code !== 0x30fb; // ・는 문장 부호
}

export function isKanji(code: number): boolean {
  return (
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0x20000 && code <= 0x3134f)
  );
}

/** 사전 키가 될 수 있는 글자 (가나·한자·々〆, 전각 영숫자) */
export function isJapanese(code: number): boolean {
  return (
    isKana(code) ||
    isKanji(code) ||
    code === 0x3005 ||
    code === 0x3006 ||
    (code >= 0xff10 && code <= 0xff19) ||
    (code >= 0xff21 && code <= 0xff3a) ||
    (code >= 0xff41 && code <= 0xff5a)
  );
}

function isAllKana(text: string): boolean {
  for (const char of text) if (!isKana(char.codePointAt(0)!)) return false;
  return true;
}

function isAllHiragana(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code < 0x3041 || code > 0x309f) return false;
  }
  return true;
}

/** 앞에서부터 이어지는 일본어 글자의 앞부분들 (긴 것부터, 코드 포인트 경계에서만 자른다) */
function prefixes(text: string): string[] {
  const chars: string[] = [];
  for (const char of text) {
    if (chars.length === MAX_LENGTH || !isJapanese(char.codePointAt(0)!)) break;
    chars.push(char);
  }
  return chars.map((_, k) => chars.slice(0, chars.length - k).join(''));
}

interface Candidate {
  readonly id: number;
  readonly flags: number;
  readonly order: number;
  readonly length: number;
  readonly source: string;
  readonly dictionaryForm: string;
  readonly reasons: readonly Reason[];
}

const grade = (flags: number) => Math.floor(flags / FLAGS.gradeUnit) % 4;
const newspaperRank = (flags: number) => Math.floor(flags / FLAGS.nfUnit) || 99;

function kanaPenalty(candidate: Candidate): number {
  const readingOnly = (candidate.flags & FLAGS.readingOnly) !== 0;
  const usuallyKana = (candidate.flags & FLAGS.usuallyKana) !== 0;
  return isAllKana(candidate.source) && readingOnly && !usuallyKana ? 1 : 0;
}

function compare(a: Candidate, b: Candidate): number {
  return (
    kanaPenalty(a) - kanaPenalty(b) ||
    grade(a.flags) - grade(b.flags) ||
    a.reasons.length - b.reasons.length ||
    newspaperRank(a.flags) - newspaperRank(b.flags) ||
    a.order - b.order ||
    a.id - b.id
  );
}

/** 본문으로 매기는 순위 (작을수록 앞). compare보다 먼저 쓴다 */
function bodyRank(candidate: Candidate, [headwords, , senses]: BodyShard[string]): number[] {
  const codes = senses.flatMap(([pos]) => pos);
  const preferred =
    PREFERRED_KANA_VERBS[candidate.dictionaryForm] ??
    (PREFERRED_SPELLINGS.has(candidate.dictionaryForm) ? candidate.dictionaryForm : undefined);
  const shortHiragana =
    isAllHiragana(candidate.source) && [...candidate.source].length <= SHORT_KANA;
  const readingOnly = (candidate.flags & FLAGS.readingOnly) !== 0;
  const mainSpelling = headwords[0] !== undefined ? normalizeKey(headwords[0]) : null;
  return [
    preferred !== undefined && headwords.includes(preferred) ? 0 : 1,
    kanaPenalty(candidate),
    shortHiragana && !codes.some((code) => FUNCTION_POS.test(code)) ? 1 : 0,
    codes.length > 0 && codes.every((code) => AFFIX_POS.test(code)) ? 1 : 0,
    !readingOnly && mainSpelling !== normalizeKey(candidate.dictionaryForm) ? 1 : 0,
  ];
}

function compareRanks(a: readonly number[], b: readonly number[]): number {
  for (let k = 0; k < a.length; k += 1) {
    if (a[k] !== b[k]) return a[k]! - b[k]!;
  }
  return 0;
}

function toEntry([headwords, readings, senses]: BodyShard[string]): DictEntry {
  return {
    headwords: [...headwords],
    readings: [...readings],
    senses: senses.map(([pos, text, korean]) => ({
      pos: [...pos],
      ko: korean ? [text] : [],
      en: korean ? [] : [text],
    })),
  };
}

export function createDictionary(source: PackSource): Dictionary {
  const loadIndex = async (keys: Iterable<string>) => {
    const buckets = [...new Set([...keys].map(indexBucket))];
    const shards = await Promise.all(buckets.map((bucket) => source.index(bucket)));
    return new Map(buckets.map((bucket, k) => [bucket, shards[k]!]));
  };

  /** 가장 긴 길이의 후보만, 같은 항목은 덜 활용된 쪽 하나만 */
  const longestCandidates = async (text: string): Promise<Candidate[]> => {
    const forms = prefixes(text).map((prefix) => ({ prefix, results: deinflect(prefix) }));
    const keyOf = new Map<string, string>();
    for (const { results } of forms) {
      for (const { text: form } of results) keyOf.set(form, normalizeKey(form));
    }
    const shards = await loadIndex(keyOf.values());
    for (const { prefix, results } of forms) {
      const found = new Map<number, Candidate>();
      results.forEach((result, k) => {
        const key = keyOf.get(result.text)!;
        (shards.get(indexBucket(key))?.[key] ?? []).forEach((value, order) => {
          const { id, flags } = decodeIndexValue(value);
          // 활용을 되돌린 말은 항목의 활용 종류와 맞아야 한다 (첫 결과는 입력 그대로)
          if (k > 0 && (flags & result.type & WORD_TYPES) === 0) return;
          const previous = found.get(id);
          if (previous !== undefined && previous.reasons.length <= result.reasons.length) return;
          found.set(id, {
            id,
            flags,
            order,
            length: prefix.length,
            source: prefix,
            dictionaryForm: result.text,
            reasons: result.reasons,
          });
        });
      });
      if (found.size > 0) return [...found.values()];
    }
    return [];
  };

  let hanjaTable: Promise<HanjaTable> | null = null;

  return {
    async lookup(text) {
      const candidates = (await longestCandidates(text)).sort(compare).slice(0, RERANK);
      const bodies = await Promise.all(
        candidates.map(async (candidate) => {
          const shard = await source.body(bodyBucket(candidate.id));
          return shard[String(candidate.id)];
        }),
      );
      return candidates
        .flatMap((candidate, k) => {
          const body = bodies[k];
          return body === undefined ? [] : [{ candidate, body, rank: bodyRank(candidate, body) }];
        })
        .sort((a, b) => compareRanks(a.rank, b.rank) || compare(a.candidate, b.candidate))
        .slice(0, MAX_MATCHES)
        .map(({ candidate, body }) => ({
          id: candidate.id,
          length: candidate.length,
          dictionaryForm: candidate.dictionaryForm,
          reasons: candidate.reasons,
          entry: toEntry(body!),
        }));
    },

    async hanja(text) {
      hanjaTable ??= source.hanja();
      const table = await hanjaTable;
      const result: Hanja[] = [];
      for (const char of text) {
        const ko = isKanji(char.codePointAt(0)!) ? table[char] : undefined;
        if (ko !== undefined) result.push({ char, ko: [...ko] });
      }
      return result;
    },
  };
}
