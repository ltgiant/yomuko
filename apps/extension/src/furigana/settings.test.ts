import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FURIGANA_STORAGE_KEY, loadFuriganaMode, saveFuriganaMode, watchFuriganaMode } from './settings';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('furigana settings', () => {
  it('defaults to always', async () => {
    expect(await loadFuriganaMode()).toBe('always');
  });

  it('saves to sync storage and reads it back', async () => {
    await saveFuriganaMode('never');

    expect(await loadFuriganaMode()).toBe('never');
    expect(await fakeBrowser.storage.sync.get(FURIGANA_STORAGE_KEY)).toEqual({
      [FURIGANA_STORAGE_KEY]: 'never',
    });
  });

  it('treats corrupted values as the default', async () => {
    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 42 });

    expect(await loadFuriganaMode()).toBe('always');
  });

  it('reports changes from other tabs as parsed modes', async () => {
    const seen = vi.fn();
    const unwatch = watchFuriganaMode(seen);

    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'hover' });
    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'bogus' });
    unwatch();
    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'never' });

    expect(seen.mock.calls).toEqual([['hover'], ['always']]);
  });
});
