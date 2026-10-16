import {
  type BodyShard,
  FLAGS,
  FLAG_RANGE,
  type HanjaTable,
  type IndexShard,
  type PackBody,
  bodyBucket,
  indexBucket,
  normalizeKey,
} from './format';
import type { PackSource } from './lookup';

export interface TestEntry {
  id: number;
  headwords?: string[];
  readings: string[];
  /** [품사 코드들, 한국어 뜻] */
  senses: [string[], string][];
  /** 0 = ichi1 등, 2 = 없음 */
  grade?: number;
  nf?: number;
  usuallyKana?: boolean;
}

function typeFlags(codes: readonly string[]): number {
  let flags = 0;
  for (const code of codes) {
    if (code === 'v1') flags |= FLAGS.v1;
    else if (code.startsWith('v5')) flags |= FLAGS.v5;
    else if (code === 'vk') flags |= FLAGS.vk;
    else if (code === 'vs-i') flags |= FLAGS.vs;
    else if (code === 'adj-i' || code === 'adj-ix') flags |= FLAGS.adjI;
    else if (code === 'vs') flags |= FLAGS.vsNoun;
    if (['prt', 'aux', 'aux-v', 'aux-adj', 'cop', 'conj'].includes(code)) flags |= FLAGS.functionWord;
  }
  return flags;
}

/** 워커 생성기(pack.py)와 같은 규칙으로 작은 팩을 메모리에 만든다 */
export function testPack(entries: readonly TestEntry[], hanja: HanjaTable = {}) {
  const index = new Map<number, Record<string, number[]>>();
  const bodies = new Map<number, Record<string, PackBody>>();
  const ordered = [...entries].sort(
    (a, b) => (a.grade ?? 2) - (b.grade ?? 2) || (a.nf || 99) - (b.nf || 99) || a.id - b.id,
  );
  for (const entry of ordered) {
    const headwords = entry.headwords ?? [];
    let flags = typeFlags(entry.senses.flatMap(([pos]) => pos));
    if (entry.usuallyKana || headwords.length === 0) flags |= FLAGS.usuallyKana;
    flags += (entry.grade ?? 2) * FLAGS.gradeUnit + (entry.nf ?? 0) * FLAGS.nfUnit;
    const headwordKeys = new Set(headwords.map(normalizeKey));
    // 키 → 히라가나만으로도 그 키가 되는 표기가 있는지
    const plain = new Map<string, boolean>();
    for (const spelling of [...headwords, ...entry.readings]) {
      const key = normalizeKey(spelling);
      plain.set(key, (plain.get(key) ?? false) || !/[\u30a1-\u30fa]/.test(spelling));
    }
    for (const [key, hasPlain] of plain) {
      let value = entry.id * FLAG_RANGE + flags;
      if (!headwordKeys.has(key)) value += FLAGS.readingOnly;
      if (!hasPlain) value += FLAGS.katakanaKey;
      const shard = index.get(indexBucket(key)) ?? {};
      (shard[key] ??= []).push(value);
      index.set(indexBucket(key), shard);
    }
    const shard = bodies.get(bodyBucket(entry.id)) ?? {};
    shard[String(entry.id)] = [
      headwords,
      entry.readings,
      entry.senses.map(([pos, text]) => [pos, text, 1] as const),
    ];
    bodies.set(bodyBucket(entry.id), shard);
  }
  const loads: string[] = [];
  const source: PackSource = {
    index: async (bucket) => {
      loads.push(`i/${bucket}`);
      return (index.get(bucket) ?? {}) as IndexShard;
    },
    body: async (bucket) => {
      loads.push(`b/${bucket}`);
      return (bodies.get(bucket) ?? {}) as BodyShard;
    },
    hanja: async () => {
      loads.push('hanja');
      return hanja;
    },
  };
  return { source, loads };
}
