import { describe, expect, it, vi } from 'vitest';
import { BODY_BUCKETS, FLAG_RANGE, INDEX_BUCKETS } from './format';
import { createPackSource } from './pack-source';

const META = {
  format: 1,
  flagRange: FLAG_RANGE,
  indexBuckets: INDEX_BUCKETS,
  bodyBuckets: BODY_BUCKETS,
};

function fakeFetch(meta: unknown = META) {
  return vi.fn(async (path: string) => (path === 'meta.json' ? meta : { path }));
}

const reads = (fetchJson: ReturnType<typeof fakeFetch>) =>
  fetchJson.mock.calls.map(([path]) => path).filter((path) => path !== 'meta.json');

describe('createPackSource', () => {
  it('reads index, body and hanja files from the pack', async () => {
    const fetchJson = fakeFetch();
    const source = createPackSource(fetchJson);

    expect(await source.index(3)).toEqual({ path: 'i/3.json' });
    expect(await source.body(508)).toEqual({ path: 'b/508.json' });
    expect(await source.hanja()).toEqual({ path: 'hanja.json' });
  });

  it('checks the pack format once before reading shards', async () => {
    const fetchJson = fakeFetch();
    const source = createPackSource(fetchJson);

    await Promise.all([source.index(1), source.body(2)]);

    expect(fetchJson.mock.calls.filter(([path]) => path === 'meta.json')).toHaveLength(1);
  });

  it('refuses a pack built with another format and tries again later', async () => {
    const fetchJson = fakeFetch({ ...META, flagRange: 65536 });
    const source = createPackSource(fetchJson);

    await expect(source.index(1)).rejects.toThrow('pnpm dict:pack');
    await expect(source.hanja()).rejects.toThrow('pnpm dict:pack');
    expect(fetchJson.mock.calls.filter(([path]) => path === 'meta.json')).toHaveLength(2);
    expect(reads(fetchJson)).toEqual([]);
  });

  it('reads each file once while it stays in the cache, even for concurrent requests', async () => {
    const fetchJson = fakeFetch();
    const source = createPackSource(fetchJson);

    await Promise.all([source.index(1), source.index(1)]);
    await source.index(1);
    await source.hanja();
    await source.hanja();

    expect(reads(fetchJson)).toEqual(['i/1.json', 'hanja.json']);
  });

  it('drops the least recently used shards beyond the limit', async () => {
    const fetchJson = fakeFetch();
    const source = createPackSource(fetchJson, { maxShards: 2 });

    await source.index(1);
    await source.index(2);
    await source.index(1); // 1을 최근에 썼다
    await source.body(1); // 2가 빠진다
    await source.index(1);
    await source.index(2);

    expect(reads(fetchJson)).toEqual(['i/1.json', 'i/2.json', 'b/1.json', 'i/2.json']);
  });

  it('forgets a failed or malformed read so that the next lookup tries again', async () => {
    const fetchJson = vi
      .fn<(path: string) => Promise<unknown>>()
      .mockImplementation(async (path) => (path === 'meta.json' ? META : { ok: true }))
      .mockImplementationOnce(async () => META)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(null);
    const source = createPackSource(fetchJson);

    await expect(source.index(1)).rejects.toThrow('offline');
    await expect(source.index(1)).rejects.toThrow('i/1.json');
    expect(await source.index(1)).toEqual({ ok: true });
  });

  it('fetches from the extension package by default', async () => {
    const fetch = vi.fn(async (url: string) =>
      Response.json(url.endsWith('meta.json') ? META : { a: [1] }),
    );
    vi.stubGlobal('fetch', fetch);
    const source = createPackSource(undefined, { resolve: (path) => `chrome-extension://x/${path}` });

    expect(await source.index(7)).toEqual({ a: [1] });
    expect(fetch).toHaveBeenCalledWith('chrome-extension://x/dict/i/7.json');
    vi.unstubAllGlobals();
  });

  it('reports a missing pack file', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    const source = createPackSource(undefined, { resolve: (path) => path });

    await expect(source.hanja()).rejects.toThrow('dict/meta.json: 404');
    vi.unstubAllGlobals();
  });
});
