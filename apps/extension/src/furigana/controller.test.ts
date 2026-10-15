import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import articleHtml from '../adapters/__fixtures__/nhk-easy-article.html?raw';
import { nhkEasy } from '../adapters/nhk-easy';
import type { SourceAdapter } from '../adapters/types';
import { startFuriganaControls } from './controller';
import { FURIGANA_STORAGE_KEY, loadFuriganaMode } from './settings';
import { FURIGANA_ATTRIBUTE } from './style';
import { type FuriganaToolbar, createFuriganaToolbar } from './toolbar';

type NativeListener = (shown: boolean) => void;

function fakeAdapter(): SourceAdapter & { fire(shown: boolean): void; stopped: boolean } {
  let listener: NativeListener | null = null;
  const adapter = {
    source: 'fake',
    stopped: false,
    articleId: () => 'x',
    findArticle: () => null,
    watchNativeFurigana(_doc: Document, onChange: NativeListener) {
      listener = onChange;
      return () => {
        adapter.stopped = true;
      };
    },
    fire(shown: boolean) {
      listener?.(shown);
    },
  };
  return adapter;
}

const mode = () => document.documentElement.getAttribute(FURIGANA_ATTRIBUTE);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function pressF(target: EventTarget = document.body): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', bubbles: true, composed: true }),
  );
}

function start(adapter: SourceAdapter = fakeAdapter(), extra: object = {}) {
  return startFuriganaControls({
    doc: document,
    adapter,
    signal: controller.signal,
    saveDelayMs: 0,
    ...extra,
  });
}

let controller: AbortController;

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '<p>本文</p>';
  controller = new AbortController();
});

afterEach(() => {
  controller.abort();
  vi.restoreAllMocks();
});

describe('startFuriganaControls', () => {
  it('applies the saved mode and shows the toolbar', async () => {
    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'hover' });

    await start();

    expect(mode()).toBe('hover');
    expect(document.querySelector('yomuko-toolbar')).not.toBeNull();
  });

  it('can use a mode that was loaded in advance', async () => {
    await start(fakeAdapter(), { initialMode: Promise.resolve('never') });

    expect(mode()).toBe('never');
  });

  it('falls back to the default mode when loading fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await start(fakeAdapter(), { initialMode: Promise.reject(new Error('storage down')) });

    expect(mode()).toBe('always');
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('cycles the mode with f and saves it', async () => {
    await start();

    pressF();
    await settle();
    expect(mode()).toBe('hover');
    pressF();
    await settle();

    expect(mode()).toBe('never');
    expect(await loadFuriganaMode()).toBe('never');
  });

  it('does not flicker back when saves echo after quick presses', async () => {
    await start();
    const setAttribute = vi.spyOn(document.documentElement, 'setAttribute');
    const applied = () =>
      setAttribute.mock.calls.filter(([name]) => name === FURIGANA_ATTRIBUTE).map(([, v]) => v);

    pressF();
    pressF();
    await settle();
    await settle();

    expect(applied()).toEqual(['hover', 'never']);
    expect(mode()).toBe('never');
  });

  it('saves only the last of quick changes', async () => {
    const set = vi.spyOn(fakeBrowser.storage.sync, 'set');
    await start(fakeAdapter(), { saveDelayMs: 50 });

    pressF();
    pressF();
    pressF();
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(set.mock.calls).toEqual([[{ [FURIGANA_STORAGE_KEY]: 'always' }]]);
  });

  it('saves choices made on the toolbar', async () => {
    let toolbar: FuriganaToolbar | undefined;
    await start(fakeAdapter(), {
      createToolbar: (...args: Parameters<typeof createFuriganaToolbar>) =>
        (toolbar = createFuriganaToolbar(...args)),
    });

    toolbar!.root.querySelector<HTMLButtonElement>('button[data-mode="never"]')!.click();
    await settle();

    expect(mode()).toBe('never');
    expect(await loadFuriganaMode()).toBe('never');
  });

  it('ignores f while typing', async () => {
    document.body.innerHTML = '<input>';
    await start();

    pressF(document.querySelector('input')!);
    await settle();

    expect(mode()).toBe('always');
  });

  it('keeps the new mode on the page when saving fails', async () => {
    await start();
    vi.spyOn(fakeBrowser.storage.sync, 'set').mockRejectedValueOnce(new Error('quota'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    pressF();
    await settle();
    await settle();

    expect(mode()).toBe('hover');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('follows changes made in another tab', async () => {
    await start();

    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'never' });
    await settle();

    expect(mode()).toBe('never');
  });

  it('adopts the page own ruby toggle as the user choice', async () => {
    const adapter = fakeAdapter();
    await start(adapter);

    adapter.fire(false);
    await settle();
    expect(mode()).toBe('never');
    expect(await loadFuriganaMode()).toBe('never');

    adapter.fire(true);
    await settle();
    expect(mode()).toBe('always');
  });

  it('works end to end with the NHK adapter', async () => {
    document.body.replaceWith(
      document.importNode(new DOMParser().parseFromString(articleHtml, 'text/html').body, true),
    );
    await start(nhkEasy);

    document.getElementById('easy-wrapper')!.classList.add('is-no-ruby');
    await settle();

    expect(mode()).toBe('never');
  });

  it('cleans up everything when the content script is invalidated', async () => {
    const adapter = fakeAdapter();
    await start(adapter);

    controller.abort();
    pressF();
    await fakeBrowser.storage.sync.set({ [FURIGANA_STORAGE_KEY]: 'never' });
    await settle();

    expect(mode()).toBeNull();
    expect(document.querySelector('yomuko-toolbar')).toBeNull();
    expect(adapter.stopped).toBe(true);
  });

  it('restores the page even if stopping the storage watch throws', async () => {
    await start();
    vi.spyOn(fakeBrowser.storage.sync.onChanged, 'removeListener').mockImplementation(() => {
      throw new Error('Extension context invalidated.');
    });

    controller.abort();

    expect(mode()).toBeNull();
    expect(document.querySelector('yomuko-toolbar')).toBeNull();
  });

  it('restores the page if starting a watcher throws', async () => {
    const adapter = fakeAdapter();
    adapter.watchNativeFurigana = () => {
      throw new Error('boom');
    };

    await expect(start(adapter)).rejects.toThrow('boom');
    controller.abort();

    expect(mode()).toBeNull();
    expect(document.querySelector('yomuko-toolbar')).toBeNull();
  });

  it('does nothing when started with an aborted signal', async () => {
    controller.abort();

    await start();

    expect(mode()).toBeNull();
    expect(document.querySelector('yomuko-toolbar')).toBeNull();
  });

  it('stops if invalidated while the saved mode is loading', async () => {
    const pending = start();
    controller.abort();
    await pending;

    expect(mode()).toBeNull();
    expect(document.querySelector('yomuko-toolbar')).toBeNull();
  });

  it('works with adapters that have no page toggle', async () => {
    const { watchNativeFurigana: _, ...plain } = fakeAdapter();

    await start(plain);

    expect(mode()).toBe('always');
  });
});
