import type { DictEntry, Hanja } from '@yomuko/contracts';
import { COPULA, type Deinflection, type Reason, WORD_TYPES, deinflect } from './deinflect';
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

/** 글 앞부분에서 사전에 있는 말 하나의 길이와 그 말로 자를 때의 비용 (본문 나누기용) */
export interface WordOption {
  readonly length: number;
  readonly cost: number;
  /** 이 길이의 후보들 (흔한 것부터, 최대 MAX_MATCHES) */
  matches(): Promise<DictionaryMatch[]>;
}

export interface Dictionary {
  /** 글 앞부분의 가장 긴 일치 후보들 (흔한 것부터, 최대 MAX_MATCHES). 없으면 빈 배열 */
  lookup(text: string): Promise<DictionaryMatch[]>;
  /** 글 앞부분에서 맞는 모든 길이 (긴 것부터) */
  options(text: string): Promise<WordOption[]>;
  /** 글에 나오는 한자의 한국 한자음 (나온 순서, 음을 모르는 글자는 뺀다) */
  hanja(text: string): Promise<Hanja[]>;
}

export const MAX_LENGTH = 16;
// 나누기 비용: 말 하나 10, 활용 한 단계 +1, 히라가나 글을 보통 한자로 쓰는 말의 읽기로만 맞추면 벌점.
// 드문 말(担う)은 말 하나보다 큰 벌점이라 になって보다 に + なって(成る)가 싸다. 신문 빈도 상위
// 말(昨日·一緒)은 어린이용 기사가 히라가나로 자주 써서 벌점을 작게 둔다(きのう가 き + のう로 갈라지지 않게)
export const WORD_COST = 10;
const KANA_READING_PENALTY = 15;
const COMMON_KANA_READING_PENALTY = 3;
const COMMON_NEWSPAPER_RANK = 20;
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

const WEAK_REASONS: ReadonlySet<Reason> = new Set(['stem', 'imperative']);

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

/**
 * 사전 키가 될 수 있는 글자 (가나·한자·々〆〇, 반각 가타카나, 전각 영문). 숫자는 사전 항목(２０ 등)으로
 * 쪼개지지 않게 넣지 않는다(본문 나누기가 숫자 묶음 하나로 둔다)
 */
export function isJapanese(code: number): boolean {
  return (
    isKana(code) ||
    isKanji(code) ||
    code === 0x3005 ||
    code === 0x3006 ||
    code === 0x3007 ||
    (code >= 0xff66 && code <= 0xff9f) ||
    (code >= 0xff21 && code <= 0xff3a) ||
    (code >= 0xff41 && code <= 0xff5a)
  );
}

function isAllKana(text: string): boolean {
  for (const char of text) if (!isKana(char.codePointAt(0)!)) return false;
  return true;
}

function hasKatakana(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code >= 0x30a1 && code <= 0x30fa) return true;
  }
  return false;
}

/** 히라가나와 가타카나가 함께 들어 있는지 (ー는 양쪽에 쓰므로 세지 않는다) */
function mixesKana(text: string): boolean {
  let hiragana = false;
  let katakana = false;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code >= 0x3041 && code <= 0x309f) hiragana = true;
    else if (code >= 0x30a1 && code <= 0x30fa) katakana = true;
  }
  return hiragana && katakana;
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
const newspaperRank = (flags: number) => Math.floor(flags / FLAGS.nfUnit) % 64 || 99;

function kanaPenalty(candidate: Candidate): number {
  const readingOnly = (candidate.flags & FLAGS.readingOnly) !== 0;
  // 조사·조동사는 한자 표제어(位 ぐらい, 乃 の)가 있어도 보통 가나로 쓴다
  const usuallyKana = (candidate.flags & (FLAGS.usuallyKana | FLAGS.functionWord)) !== 0;
  return isAllKana(candidate.source) && readingOnly && !usuallyKana ? 1 : 0;
}

function wordCost(candidate: Candidate): number {
  // 등급 0(ichi1 등) 중 신문 빈도 순위가 낮은(드문) 말만 큰 벌점. 순위가 없는 好き 같은 말은 흔한 쪽
  const rank = newspaperRank(candidate.flags);
  const common = grade(candidate.flags) === 0 && (rank <= COMMON_NEWSPAPER_RANK || rank === 99);
  const penalty = common ? COMMON_KANA_READING_PENALTY : KANA_READING_PENALTY;
  // 드문 항목(우선순위 등급 1·2)은 조금 비싸게 해 흔한 말끼리의 나눔을 고른다 (が + ある > があ + る)
  return (
    WORD_COST + penalty * kanaPenalty(candidate) + candidate.reasons.length + grade(candidate.flags)
  );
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
  // 연용형·명령형만 되돌린 후보(いい → 言う, あれ → 有る)는 대표 동사라도 앞세우지 않는다
  const weak = candidate.reasons.length > 0 && candidate.reasons.every((r) => WEAK_REASONS.has(r));
  const preferred = weak
    ? undefined
    : (PREFERRED_KANA_VERBS[candidate.dictionaryForm] ??
      (PREFERRED_SPELLINGS.has(candidate.dictionaryForm) ? candidate.dictionaryForm : undefined));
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

// 본문을 나눌 때 위치마다 같은 앞부분을 다시 되돌리지 않게 기억한다 (넘치면 비운다)
const DEINFLECT_MEMO = 4096;

export function createDictionary(source: PackSource): Dictionary {
  const memo = new Map<string, Deinflection[]>();
  const deinflected = (text: string): Deinflection[] => {
    let results = memo.get(text);
    if (results === undefined) {
      if (memo.size >= DEINFLECT_MEMO) memo.clear();
      results = deinflect(text);
      memo.set(text, results);
    }
    return results;
  };

  const loadIndex = async (keys: Iterable<string>) => {
    const buckets = [...new Set([...keys].map(indexBucket))];
    const shards = await Promise.all(buckets.map((bucket) => source.index(bucket)));
    return new Map(buckets.map((bucket, k) => [bucket, shards[k]!]));
  };

  /** 길이별 후보 묶음 (긴 것부터). 같은 항목은 덜 활용된 쪽 하나만. all이 아니면 가장 긴 것만 */
  const candidateGroups = async (text: string, all: boolean): Promise<Candidate[][]> => {
    const groups: Candidate[][] = [];
    const forms = prefixes(text).map((prefix) => ({ prefix, results: deinflected(prefix) }));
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
          const typed = (result.type & COPULA) === 0;
          if (k > 0 && typed && (flags & result.type & WORD_TYPES) === 0) return;
          // 가타카나로만 쓰는 말(ガス)은 히라가나 글(がす)과 맞추지 않는다
          if ((flags & FLAGS.katakanaKey) !== 0 && !hasKatakana(prefix)) return;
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
      const kept = mixesKana(prefix) ? await spelledAsWritten([...found.values()]) : [...found.values()];
      if (kept.length === 0) continue;
      groups.push(kept);
      if (!all) break;
    }
    return groups;
  };

  /**
   * 키는 가타카나를 히라가나로 바꿔 비교하므로 の+ニ도 のに와 같아진다. 히라가나와 가타카나가 섞인
   * 글은 사전 표기(표제어·읽기)가 글자 그대로 같은 항목만 남긴다 (サボる는 남고 のニ는 빠진다)
   */
  const spelledAsWritten = async (candidates: Candidate[]): Promise<Candidate[]> => {
    const bodies = await Promise.all(
      candidates.map(async ({ id }) => (await source.body(bodyBucket(id)))[String(id)]),
    );
    return candidates.filter((candidate, k) => {
      const body = bodies[k];
      return (
        body !== undefined &&
        (body[0].includes(candidate.dictionaryForm) || body[1].includes(candidate.dictionaryForm))
      );
    });
  };

  let hanjaTable: Promise<HanjaTable> | null = null;

  const rank = async (group: readonly Candidate[]): Promise<DictionaryMatch[]> => {
      const candidates = [...group].sort(compare).slice(0, RERANK);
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
  };

  return {
    async lookup(text) {
      const [longest] = await candidateGroups(text, false);
      return longest === undefined ? [] : rank(longest);
    },

    async options(text) {
      return (await candidateGroups(text, true)).map((group) => ({
        length: group[0]!.length,
        cost: Math.min(...group.map(wordCost)),
        matches: () => rank(group),
      }));
    },

    async hanja(text) {
      if (hanjaTable === null) {
        const loading = source.hanja();
        hanjaTable = loading;
        // 한 번 실패한 읽기를 붙잡고 있지 않는다 (다음 분석이 다시 읽는다)
        loading.catch(() => {
          if (hanjaTable === loading) hanjaTable = null;
        });
      }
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
