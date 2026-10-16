import type { BodyShard, HanjaTable, IndexShard } from './format';
import type { PackSource } from './lookup';

export interface PackSourceOptions {
  /** 메모리에 둘 조각 수 (색인·본문 합계). 조각 평균 30KB 안팎 */
  maxShards?: number;
  /** 확장 안 파일의 URL (browser.runtime.getURL) */
  resolve?: (path: string) => string;
}

const MAX_SHARDS = 256;

/**
 * 확장에 들어 있는 사전 팩(public/dict)을 조각 단위로 읽는다 (서비스 워커). 최근에 쓴 조각만
 * 메모리에 두어 iOS의 확장 메모리 한도 안에 머문다. 같은 조각을 동시에 찾으면 한 번만 읽는다.
 */
export function createPackSource(
  fetchJson?: (path: string) => Promise<unknown>,
  { maxShards = MAX_SHARDS, resolve = (path) => browser.runtime.getURL(`/${path}` as never) }: PackSourceOptions = {},
): PackSource {
  const read =
    fetchJson ??
    (async (path: string) => {
      const response = await fetch(resolve(`dict/${path}`));
      if (!response.ok) throw new Error(`dict/${path}: ${response.status}`);
      return response.json() as Promise<unknown>;
    });

  // Map은 넣은 순서를 지키므로 다시 쓸 때 맨 뒤로 옮기면 맨 앞이 가장 오래된 조각이다
  const shards = new Map<string, Promise<unknown>>();
  const shard = (path: string): Promise<unknown> => {
    const cached = shards.get(path);
    if (cached !== undefined) {
      shards.delete(path);
      shards.set(path, cached);
      return cached;
    }
    const loading = read(path);
    shards.set(path, loading);
    loading.catch(() => {
      if (shards.get(path) === loading) shards.delete(path);
    });
    while (shards.size > maxShards) shards.delete(shards.keys().next().value!);
    return loading;
  };

  let hanja: Promise<unknown> | null = null;
  return {
    index: (bucket) => shard(`i/${bucket}.json`) as Promise<IndexShard>,
    body: (bucket) => shard(`b/${bucket}.json`) as Promise<BodyShard>,
    hanja: () => {
      if (hanja === null) {
        const loading = read('hanja.json');
        hanja = loading;
        loading.catch(() => {
          hanja = null;
        });
      }
      return hanja as Promise<HanjaTable>;
    },
  };
}
