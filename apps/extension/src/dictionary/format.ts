/**
 * 사전 팩 형식 (ADR-9). 워커 생성기(services/worker/src/yomuko_worker/dictionary/pack.py)와
 * 같은 규칙이어야 한다. 두 쪽 테스트가 packages/contracts/fixtures/dict-pack.json을 함께 읽는다.
 */

export const INDEX_BUCKETS = 512;
export const BODY_BUCKETS = 509;
export const FLAG_RANGE = 262144;

export const FLAGS = {
  v1: 1,
  v5: 2,
  vk: 4,
  vs: 8,
  adjI: 16,
  vsNoun: 32,
  usuallyKana: 64,
  readingOnly: 128,
  gradeUnit: 256,
  nfUnit: 1024,
  /** 키를 만든 표기가 모두 가타카나를 담고 있다 (ガス → がす). 히라가나 글은 이 키와 맞추지 않는다 */
  katakanaKey: 65536,
  /** 조사·조동사·계사·접속사 뜻이 있는 항목 (の, ぐらい, です) */
  functionWord: 131072,
} as const;

/** `i/{n}.json`: 정규화한 키 → 색인 값 목록 (흔한 항목부터) */
export type IndexShard = Readonly<Record<string, readonly number[]>>;
/** 뜻 하나: [품사 코드들, 글, 1=한국어 / 0=영어] */
export type PackSense = readonly [readonly string[], string, 0 | 1];
/** `b/{n}.json`의 항목: [표제어들, 읽기들, 뜻들] */
export type PackBody = readonly [readonly string[], readonly string[], readonly PackSense[]];
export type BodyShard = Readonly<Record<string, PackBody>>;
/** `hanja.json`: 한자 → 한국 한자음들 */
export type HanjaTable = Readonly<Record<string, readonly string[]>>;

export const PACK_FORMAT = 1;

/** 팩(meta.json)이 이 코드와 같은 규칙으로 만들어졌는지. 다르면 고칠 방법을 담은 문장, 같으면 null */
export function packMetaProblem(meta: unknown): string | null {
  const fields = typeof meta === 'object' && meta !== null ? (meta as Record<string, unknown>) : {};
  const same =
    fields.format === PACK_FORMAT &&
    fields.flagRange === FLAG_RANGE &&
    fields.indexBuckets === INDEX_BUCKETS &&
    fields.bodyBuckets === BODY_BUCKETS;
  return same ? null : '사전 팩 형식이 확장과 맞지 않습니다. pnpm dict:pack으로 다시 만드세요';
}

/** 가타카나를 히라가나로 바꾼다(ァ..ヶ). 사전 키도 같은 규칙으로 만들어졌다 */
export function normalizeKey(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0)!;
    out += code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : char;
  }
  return out;
}

function isKana(code: number): boolean {
  return code >= 0x3041 && code <= 0x30ff;
}

/** 가나 키는 앞 두 글자, 나머지는 첫 글자 (코드 포인트 단위) */
export function shardKey(key: string): string {
  const chars = Array.from(key);
  const first = chars[0];
  if (first === undefined) return '';
  return isKana(first.codePointAt(0)!) && chars.length >= 2 ? chars[0]! + chars[1]! : first;
}

export function indexBucket(key: string): number {
  let folded = 0;
  for (const char of shardKey(key)) folded = folded * 31 + char.codePointAt(0)!;
  return folded % INDEX_BUCKETS;
}

export function bodyBucket(id: number): number {
  return id % BODY_BUCKETS;
}

export function decodeIndexValue(value: number): { id: number; flags: number } {
  return { id: Math.floor(value / FLAG_RANGE), flags: value % FLAG_RANGE };
}
