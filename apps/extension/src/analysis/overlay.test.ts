import type { Analysis } from '@yomuko/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFuriganaToolbar } from '../furigana/toolbar';
import { fixtureAnalysis, renderFixture } from '../hit-test/test-helpers';
import type { DictionaryModeOptions } from '../popup/mode';
import type { TranslationOptions } from '../translation/controller';
import { createOverlay, toolbarStatus } from './overlay';

let controller: AbortController;

beforeEach(() => {
  controller = new AbortController();
});

afterEach(() => {
  controller.abort();
});

function setup(extra: { translation?: boolean } = {}) {
  const dictionaryUpdates: Analysis[] = [];
  const translationUpdates: Analysis[] = [];
  const startDictionary = vi.fn(async (options: DictionaryModeOptions) => {
    dictionaryUpdates.push(options.analysis);
    return { setAnalysis: (next: Analysis) => void dictionaryUpdates.push(next) };
  });
  const startTranslation = vi.fn((options: TranslationOptions) => {
    translationUpdates.push(options.analysis);
    return { setAnalysis: (next: Analysis) => void translationUpdates.push(next) };
  });
  const retry = vi.fn();
  const overlay = createOverlay({
    doc: document,
    map: renderFixture(),
    signal: controller.signal,
    toolbar: null,
    creditsUrl: 'https://yomuko.example/credits',
    retry,
    startDictionary,
    startTranslation,
    ...extra,
  });
  return { overlay, startDictionary, startTranslation, dictionaryUpdates, translationUpdates, retry };
}

describe('createOverlay', () => {
  it('starts the dictionary and translation with the first analysis', async () => {
    const { overlay, startDictionary, startTranslation } = setup();

    overlay.onAnalysis(fixtureAnalysis);
    await Promise.resolve();

    expect(startDictionary).toHaveBeenCalledOnce();
    expect(startTranslation).toHaveBeenCalledOnce();
    expect(startDictionary.mock.calls[0]![0].creditsUrl).toBe('https://yomuko.example/credits');
  });

  it('forwards later analyses, even before the dictionary finished starting', async () => {
    const { overlay, startDictionary, dictionaryUpdates, translationUpdates } = setup();
    const pending = { ...fixtureAnalysis, glossStatus: 'pending' as const };
    const ready = { ...fixtureAnalysis, glossStatus: 'ready' as const };

    overlay.onAnalysis(pending);
    overlay.onAnalysis(ready);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(startDictionary).toHaveBeenCalledOnce();
    expect(dictionaryUpdates).toEqual([pending, ready]);
    expect(translationUpdates).toEqual([pending, ready]);
  });

  it('leaves out the translation toggle when translations are unavailable (local analysis)', async () => {
    const { overlay, startDictionary, startTranslation, dictionaryUpdates } = setup({
      translation: false,
    });

    overlay.onAnalysis(fixtureAnalysis);
    overlay.onAnalysis(fixtureAnalysis);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(startDictionary).toHaveBeenCalledOnce();
    expect(startTranslation).not.toHaveBeenCalled();
    expect(dictionaryUpdates).toHaveLength(2);
  });

  it('wires the translation retry to the session retry', () => {
    const { overlay, startTranslation, retry } = setup();

    overlay.onAnalysis(fixtureAnalysis);
    startTranslation.mock.calls[0]![0].onRetry();

    expect(retry).toHaveBeenCalledOnce();
  });

  it('logs a dictionary that fails to start instead of leaving the rejection unhandled', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const overlay = createOverlay({
      doc: document,
      map: renderFixture(),
      signal: controller.signal,
      toolbar: null,
      creditsUrl: 'https://yomuko.example/credits',
      retry: () => {},
      startDictionary: async () => {
        throw new Error('storage down');
      },
      startTranslation: () => ({ setAnalysis: () => {} }),
    });

    overlay.onAnalysis(fixtureAnalysis);
    overlay.onAnalysis(fixtureAnalysis);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('uses the real starters by default', async () => {
    const toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect: () => {} });
    const overlay = createOverlay({
      doc: document,
      map: renderFixture(),
      signal: controller.signal,
      toolbar,
      creditsUrl: 'https://yomuko.example/credits',
      retry: () => {},
    });

    overlay.onAnalysis(fixtureAnalysis);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(toolbar.root.querySelector('button[data-toggle="번역"]')).not.toBeNull();
    controller.abort();
    toolbar.destroy();
  });
});

describe('toolbarStatus', () => {
  const retry = () => {};

  it('maps session states to the toolbar', () => {
    expect(toolbarStatus({ state: 'loading' }, retry)).toEqual({ state: 'loading' });
    expect(toolbarStatus({ state: 'ready', glossStatus: 'pending' }, retry)).toBeNull();
    expect(toolbarStatus({ state: 'error', message: 'x', code: 'c', retryable: true }, retry)).toEqual({
      state: 'error',
      message: 'x',
      code: 'c',
      onRetry: retry,
    });
    expect(toolbarStatus({ state: 'error', message: 'x', retryable: false }, retry)).toEqual({
      state: 'error',
      message: 'x',
    });
  });
});
