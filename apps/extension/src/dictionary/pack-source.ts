import { type BodyShard, type HanjaTable, type IndexShard, packMetaProblem } from './format';
import type { PackSource } from './lookup';

export interface PackSourceOptions {
  /** 메모리에 둘 조각 수 (색인·본문 합계). 조각 하나는 읽은 뒤 수백 KB까지 쓴다 */
  maxShards?: number;
  /** 확장 안 파일의 URL (browser.runtime.getURL) */
  resolve?: (path: string) => string;
}

// iOS는 확장 메모리 한도를 밝히지 않는다. 기사 하나(조각 100여 개)가 들어갈 만큼만 둔다
const MAX_SHARDS = 128;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 팩이 이 코드와 같은 규칙으로 만들어졌는지. 다르면 엉뚱한 뜻이 나오므로 쓰지 않는다 */
function checkMeta(meta: unknown): void {
  const problem = packMetaProblem(meta);
  if (problem !== null) throw new Error(problem);
}

function defaultResolve(path: string): string {
  return browser.runtime.getURL(`/${path}` as Parameters<typeof browser.runtime.getURL>[0]);
}

/**
 * 확장에 들어 있는 사전 팩(public/dict)을 조각 단위로 읽는다 (서비스 워커). 처음에 meta.json으로
 * 형식을 확인하고, 최근에 쓴 조각만 메모리에 둔다. 같은 조각을 동시에 찾으면 한 번만 읽는다.
 * 실패한 읽기는 붙잡지 않아 다음 조회가 다시 읽는다.
 */
export function createPackSource(
  fetchJson?: (path: string) => Promise<unknown>,
  { maxShards = MAX_SHARDS, resolve = defaultResolve }: PackSourceOptions = {},
): PackSource {
  const read =
    fetchJson ??
    (async (path: string) => {
      const response = await fetch(resolve(`dict/${path}`));
      if (!response.ok) throw new Error(`dict/${path}: ${response.status}`);
      return response.json() as Promise<unknown>;
    });

  /** 실패하면 비우는 한 번짜리 읽기 */
  const once = <T>(load: () => Promise<T>): (() => Promise<T>) => {
    let pending: Promise<T> | null = null;
    return () => {
      if (pending === null) {
        const loading = load();
        pending = loading;
        loading.catch(() => {
          if (pending === loading) pending = null;
        });
      }
      return pending;
    };
  };

  const ready = once(async () => checkMeta(await read('meta.json')));
  const readRecord = async (path: string): Promise<Record<string, unknown>> => {
    await ready();
    const data = await read(path);
    if (!isRecord(data)) throw new Error(`dict/${path}: 형식이 올바르지 않습니다`);
    return data;
  };

  // Map은 넣은 순서를 지키므로 다시 쓸 때 맨 뒤로 옮기면 맨 앞이 가장 오래된 조각이다
  const shards = new Map<string, Promise<unknown>>();
  const shard = (path: string): Promise<unknown> => {
    const cached = shards.get(path);
    if (cached !== undefined) {
      shards.delete(path);
      shards.set(path, cached);
      return cached;
    }
    const loading = readRecord(path);
    shards.set(path, loading);
    loading.catch(() => {
      if (shards.get(path) === loading) shards.delete(path);
    });
    while (shards.size > maxShards) shards.delete(shards.keys().next().value!);
    return loading;
  };

  const hanja = once(() => readRecord('hanja.json'));
  return {
    index: (bucket) => shard(`i/${bucket}.json`) as Promise<IndexShard>,
    body: (bucket) => shard(`b/${bucket}.json`) as Promise<BodyShard>,
    hanja: () => hanja() as Promise<HanjaTable>,
  };
}
