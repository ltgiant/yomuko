import { describe, expect, it, vi } from 'vitest';
import { createPackSource } from './pack-source';

function fakeFetch() {
  return vi.fn(async (path: string) => ({ path }));
}

describe('createPackSource', () => {
  it('reads index, body and hanja files from the pack', async () => {
    const fetchJson = fakeFetch();
    const source = createPackSource(fetchJson);

    expect(await source.index(3)).toEqual({ path: 'i/3.json' });
    expect(await source.body(508)).toEqual({ path: 'b/508.json' });
    expect(await source.hanja()).toEqual({ path: 'hanja.json' });
  });

  it('reads each file once while it stays in the cache, even for concurrent requests', async () => {
    const fetchJson = fakeFetch();
    const source = createPackSource(fetchJson);

    await Promise.all([source.index(1), source.index(1)]);
    await source.index(1);
    await source.hanja();
    await source.hanja();

    expect(fetchJson.mock.calls.map(([path]) => path)).toEqual(['i/1.json', 'hanja.json']);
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

    expect(fetchJson.mock.calls.map(([path]) => path)).toEqual([
      'i/1.json',
      'i/2.json',
      'b/1.json',
      'i/2.json',
    ]);
  });

  it('forgets a failed read so that the next lookup tries again', async () => {
    const fetchJson = vi
      .fn<(path: string) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true });
    const source = createPackSource(fetchJson);

    await expect(source.index(1)).rejects.toThrow('offline');
    expect(await source.index(1)).toEqual({ ok: true });
  });

  it('fetches from the extension package by default', async () => {
    const fetch = vi.fn(async () => new Response('{"a":[1]}'));
    vi.stubGlobal('fetch', fetch);
    const source = createPackSource(undefined, { resolve: (path) => `chrome-extension://x/${path}` });

    expect(await source.index(7)).toEqual({ a: [1] });
    expect(fetch).toHaveBeenCalledWith('chrome-extension://x/dict/i/7.json');
    vi.unstubAllGlobals();
  });

  it('reports a missing pack file', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    const source = createPackSource(undefined, { resolve: (path) => path });

    await expect(source.hanja()).rejects.toThrow('dict/hanja.json: 404');
    vi.unstubAllGlobals();
  });
});
