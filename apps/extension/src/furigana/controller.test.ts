import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { startFuriganaMode } from './controller';
import type { FuriganaMode } from './mode';
import { FURIGANA_STORAGE_KEY, saveFuriganaMode } from './settings';
import { FURIGANA_ATTRIBUTE } from './style';

const mode = () => document.documentElement.getAttribute(FURIGANA_ATTRIBUTE);
const ourStyle = () => document.querySelector(`style[${OVERLAY_ATTRIBUTE}]`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let controller: AbortController;

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '<p><ruby>漢字<rt>かんじ</rt></ruby></p>';
  controller = new AbortController();
});

afterEach(() => {
  controller.abort();
  vi.restoreAllMocks();
});

describe('startFuriganaMode', () => {
  it('applies the saved mode to any page', async () => {
    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'hover' });

    await startFuriganaMode({ doc: document, signal: controller.signal });

    expect(mode()).toBe('hover');
  });

  it('leaves the page alone in the default mode so the site own ruby toggle keeps working', async () => {
    await startFuriganaMode({ doc: document, signal: controller.signal });

    expect(mode()).toBeNull();
    expect(ourStyle()).toBeNull();
  });

  it('follows changes made in the settings screen', async () => {
    await startFuriganaMode({ doc: document, signal: controller.signal });

    await saveFuriganaMode('never');
    await settle();
    expect(mode()).toBe('never');

    await saveFuriganaMode('always');
    await settle();
    expect(mode()).toBeNull();
    expect(ourStyle()).toBeNull();
  });

  it('keeps a change that arrives while the saved mode is still loading', async () => {
    let finish!: (value: FuriganaMode) => void;
    const load = () => new Promise<FuriganaMode>((resolve) => (finish = resolve));
    let push!: (value: FuriganaMode) => void;
    const watch = (onChange: (value: FuriganaMode) => void) => {
      push = onChange;
      return () => {};
    };

    const started = startFuriganaMode({ doc: document, signal: controller.signal, load, watch });
    push('never');
    finish('hover'); // 바뀌기 전에 읽은 값
    await started;

    expect(mode()).toBe('never');
  });

  it('uses the default mode when the setting cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const load = () => Promise.reject(new Error('storage down'));

    await startFuriganaMode({ doc: document, signal: controller.signal, load });

    expect(mode()).toBeNull();
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('restores the page even if releasing the storage watch throws (extension context gone)', async () => {
    const watch = () => () => {
      throw new Error('Extension context invalidated.');
    };
    await startFuriganaMode({
      doc: document,
      signal: controller.signal,
      load: () => Promise.resolve('never'),
      watch,
    });

    expect(() => controller.abort()).not.toThrow();
    expect(mode()).toBeNull();
    expect(ourStyle()).toBeNull();
  });

  it('restores the page and stops following when the extension goes away', async () => {
    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'never' });
    await startFuriganaMode({ doc: document, signal: controller.signal });

    controller.abort();
    await saveFuriganaMode('hover');
    await settle();

    expect(mode()).toBeNull();
    expect(ourStyle()).toBeNull();
  });

  it('does nothing when stopped before the setting is read', async () => {
    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'never' });
    const started = startFuriganaMode({ doc: document, signal: controller.signal });
    controller.abort();
    await started;

    expect(mode()).toBeNull();
  });
});
