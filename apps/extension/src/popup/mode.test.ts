import type { Analysis } from '@yomuko/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createFuriganaToolbar } from '../furigana/toolbar';
import { fixtureAnalysis, renderFixture } from '../hit-test/test-helpers';
import type { DictionaryPopupOptions } from './controller';
import { startDictionaryMode } from './mode';
import { DICTIONARY_STORAGE_KEY, loadDictionaryEnabled } from './settings';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function pressD(): void {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, composed: true }),
  );
}

let controller: AbortController;
let popups: { signal: AbortSignal; analyses: Analysis[] }[];

function start(extra: object = {}) {
  const toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect: () => {} });
  const mode = startDictionaryMode({
    doc: document,
    map: renderFixture(),
    analysis: fixtureAnalysis,
    signal: controller.signal,
    creditsUrl: 'https://yomuko.example/credits',
    toolbar,
    saveDelayMs: 0,
    startPopup: (options: DictionaryPopupOptions) => {
      const record = { signal: options.signal, analyses: [options.analysis] };
      popups.push(record);
      return { setAnalysis: (next) => void record.analyses.push(next) };
    },
    ...extra,
  });
  return { mode, toolbar };
}

const toggleButton = (toolbar: ReturnType<typeof createFuriganaToolbar>) =>
  toolbar.root.querySelector<HTMLButtonElement>('button[data-toggle="사전"]')!;

beforeEach(() => {
  fakeBrowser.reset();
  controller = new AbortController();
  popups = [];
});

afterEach(() => {
  controller.abort();
  document.querySelectorAll('yomuko-toolbar').forEach((element) => element.remove());
  vi.restoreAllMocks();
});

describe('startDictionaryMode', () => {
  it('starts the popup when enabled (the default) and shows a pressed toggle', async () => {
    const { toolbar } = start();
    await settle();

    expect(popups).toHaveLength(1);
    expect(popups[0]!.signal.aborted).toBe(false);
    expect(toggleButton(toolbar).getAttribute('aria-pressed')).toBe('true');
  });

  it('turns off and on with d, saving the choice', async () => {
    const { toolbar } = start();
    await settle();

    pressD();
    await settle();
    expect(popups[0]!.signal.aborted).toBe(true);
    expect(toggleButton(toolbar).getAttribute('aria-pressed')).toBe('false');
    expect(await loadDictionaryEnabled()).toBe(false);

    pressD();
    await settle();
    expect(popups).toHaveLength(2);
    expect(popups[1]!.signal.aborted).toBe(false);
  });

  it('toggles from the toolbar button', async () => {
    const { toolbar } = start();
    await settle();

    toggleButton(toolbar).click();
    await settle();

    expect(popups[0]!.signal.aborted).toBe(true);
  });

  it('stays off when the saved choice is off', async () => {
    await fakeBrowser.storage.sync.set({ [DICTIONARY_STORAGE_KEY]: false });

    const { toolbar } = start();
    await settle();

    expect(popups).toHaveLength(0);
    expect(toggleButton(toolbar).getAttribute('aria-pressed')).toBe('false');
  });

  it('follows another tab turning it off', async () => {
    start();
    await settle();

    await fakeBrowser.storage.sync.set({ [DICTIONARY_STORAGE_KEY]: false });
    await settle();

    expect(popups[0]!.signal.aborted).toBe(true);
  });

  it('forwards analysis updates to the running popup and to later ones', async () => {
    const { mode } = start();
    const handle = await mode;
    const pending: Analysis = { ...fixtureAnalysis, glossStatus: 'pending' };

    handle.setAnalysis(pending);
    pressD();
    pressD();
    await settle();

    expect(popups[0]!.analyses.at(-1)).toBe(pending);
    expect(popups[1]!.analyses[0]).toBe(pending);
  });

  it('treats corrupted stored values as on', async () => {
    await fakeBrowser.storage.sync.set({ [DICTIONARY_STORAGE_KEY]: 'yes' });

    start();
    await settle();

    expect(popups).toHaveLength(1);
  });

  it('stops the popup and removes its toggle when aborted', async () => {
    const { toolbar } = start();
    await settle();

    controller.abort();

    expect(popups[0]!.signal.aborted).toBe(true);
    expect(toolbar.root.querySelector('button[data-toggle="사전"]')).toBeNull();
    pressD();
    await settle();
    expect(popups).toHaveLength(1);
  });

  it('stops if invalidated while the saved choice is loading', async () => {
    const { mode, toolbar } = start();
    controller.abort();
    await mode;

    expect(popups).toHaveLength(0);
    expect(toolbar.root.querySelector('button[data-toggle="사전"]')).toBeNull();
  });

  it('works without a toolbar and with an already aborted signal', async () => {
    controller.abort();
    const handle = await startDictionaryMode({
      doc: document,
      map: renderFixture(),
      analysis: fixtureAnalysis,
      signal: controller.signal,
      creditsUrl: 'x',
      toolbar: null,
      startPopup: () => {
        throw new Error('should not start');
      },
    });

    expect(() => handle.setAnalysis(fixtureAnalysis)).not.toThrow();
  });
});
