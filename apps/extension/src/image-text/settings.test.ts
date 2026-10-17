import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  IMAGE_TEXT_STORAGE_KEY,
  loadImageTextEnabled,
  saveImageTextEnabled,
  watchImageTextEnabled,
} from './settings';

beforeEach(() => fakeBrowser.reset());

describe('image text setting', () => {
  it('is on by default and ignores values that are not booleans', async () => {
    expect(await loadImageTextEnabled()).toBe(true);
    await fakeBrowser.storage.sync.set({ [IMAGE_TEXT_STORAGE_KEY]: 'no' });
    expect(await loadImageTextEnabled()).toBe(true);
  });

  it('saves and reports changes', async () => {
    const seen: boolean[] = [];
    const stop = watchImageTextEnabled((enabled) => seen.push(enabled));

    await saveImageTextEnabled(false);
    stop();

    expect(await loadImageTextEnabled()).toBe(false);
    expect(seen).toEqual([false]);
  });
});
