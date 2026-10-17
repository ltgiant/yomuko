import type { Analysis } from '@yomuko/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { OcrResult } from '../snapshot/payload';
import { createImageTextStore } from './store';

const JAPANESE: OcrResult = {
  width: 100,
  height: 40,
  lines: [{ text: '日本', x: 0, y: 0, width: 80, height: 40 }],
};

function analysisOf(text: string): Analysis {
  return {
    analysisId: 'local',
    dict: {},
    gloss: null,
    glossStatus: 'disabled',
    sentences: [],
    tokens: [
      {
        i: 0,
        start: 0,
        end: text.length,
        surface: text,
        lemma: text,
        reading: text,
        pos: ['名詞'],
        dictIds: [],
        hanja: [],
        parts: [],
      },
    ],
  };
}

const analyze = async (text: string) => analysisOf(text);

/** 요청마다 손으로 끝내는 OCR */
function manualOcr() {
  const started: string[] = [];
  const finish: (() => void)[] = [];
  const ocr = (url: string) =>
    new Promise<OcrResult | null>((resolve) => {
      started.push(url);
      finish.push(() => resolve(null));
    });
  return { ocr, started, finish };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createImageTextStore', () => {
  it('reads the text of an image once and analyzes it on the device', async () => {
    const ocr = vi.fn(async () => JAPANESE);
    const spy = vi.fn(analyze);
    const store = createImageTextStore({ ocr, analyze: spy });

    expect(store.peek('https://a/1.png')).toBeUndefined();
    const [first, second] = await Promise.all([store.get('https://a/1.png'), store.get('https://a/1.png')]);

    expect(first).toBe(second);
    expect(first?.text.text).toBe('日本');
    expect(first?.index.words.map((w) => w.surface)).toEqual(['日本']);
    expect(store.peek('https://a/1.png')).toBe(first);
    expect(ocr).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith('日本');
  });

  it('remembers images without Japanese as empty without analyzing them', async () => {
    const spy = vi.fn();
    const store = createImageTextStore({
      ocr: async () => ({ ...JAPANESE, lines: [{ ...JAPANESE.lines[0]!, text: 'SALE' }] }),
      analyze: spy,
    });

    expect(await store.get('u')).toBeNull();
    expect(store.peek('u')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('runs at most the given number of reads at a time, newest first', async () => {
    const { ocr, started, finish } = manualOcr();
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1 });

    void store.get('a');
    void store.get('b');
    void store.get('c');
    await Promise.resolve();
    expect(started).toEqual(['a']);

    finish[0]!();
    await tick();
    expect(started).toEqual(['a', 'c']);
  });

  it('drops the oldest waiting requests when too many pile up', async () => {
    const { ocr, started, finish } = manualOcr();
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1, maxQueued: 2 });

    void store.get('a');
    const b = store.get('b');
    void store.get('c');
    void store.get('d');

    expect(await b).toBeNull();
    expect(store.peek('b')).toBeUndefined(); // 버린 요청은 기억하지 않는다
    finish[0]!();
    await tick();
    finish[1]!();
    await tick();
    expect(started).toEqual(['a', 'd', 'c']);
  });

  it('reads the image the user is waiting for before images read ahead', async () => {
    const { ocr, started, finish } = manualOcr();
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1, maxQueued: 2 });

    void store.get('a');
    const hovered = store.get('b', { urgent: true });
    for (const url of ['c', 'd', 'e', 'f']) void store.get(url);
    store.cancel('b'); // 화면을 벗어나도 사용자가 기다리는 것은 둔다

    finish[0]!();
    await tick();
    expect(started).toEqual(['a', 'b']);
    finish[1]!();
    expect(await hovered).toBeNull();
  });

  it('keeps only the latest image the user waits for at the front', async () => {
    const { ocr, started, finish } = manualOcr();
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1 });

    void store.get('a');
    void store.get('b', { urgent: true });
    void store.get('c');
    void store.get('d', { urgent: true }); // 다른 이미지로 옮겨 갔다
    store.cancel('b'); // 앞의 것은 이제 미리 읽기라 거둘 수 있다

    finish[0]!();
    await tick();
    finish[1]!();
    await tick();
    expect(started).toEqual(['a', 'd', 'c']);
  });

  it('turns a waiting read-ahead into the user’s request', async () => {
    const { ocr, started, finish } = manualOcr();
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1 });

    void store.get('a');
    void store.get('b');
    void store.get('c');
    void store.get('b', { urgent: true });

    finish[0]!();
    await tick();
    expect(started).toEqual(['a', 'b']);
  });

  it('withdraws a request that has not started yet', async () => {
    const { ocr, started, finish } = manualOcr();
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1 });

    void store.get('a');
    const b = store.get('b');
    store.cancel('b');

    expect(await b).toBeNull();
    finish[0]!();
    await tick();
    expect(started).toEqual(['a']);
    void store.get('b'); // 다시 요청하면 새로 읽는다
    await tick();
    expect(started).toEqual(['a', 'b']);
  });

  it('withdraws everything when the page goes away and stays quiet afterwards', async () => {
    const { ocr, started, finish } = manualOcr();
    const controller = new AbortController();
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1, signal: controller.signal });

    void store.get('a');
    const b = store.get('b');
    controller.abort();

    expect(await b).toBeNull();
    expect(await store.get('c')).toBeNull();
    finish[0]!();
    await tick();
    expect(started).toEqual(['a']);
  });

  it('does not start waiting requests after being switched off', async () => {
    const { ocr, started, finish } = manualOcr();
    let enabled = true;
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1, isEnabled: () => enabled });

    void store.get('a');
    const b = store.get('b');
    enabled = false;
    finish[0]!();

    expect(await b).toBeNull();
    expect(started).toEqual(['a']);
  });

  it('waits before trying a failed image again', async () => {
    let clock = 0;
    const ocr = vi.fn().mockRejectedValueOnce(new Error('native')).mockResolvedValue(JAPANESE);
    const store = createImageTextStore({ ocr, analyze, retryAfterMs: 1000, now: () => clock });

    expect(await store.get('u')).toBeNull();
    expect(store.peek('u')).toBeUndefined();
    expect(await store.get('u')).toBeNull();
    expect(ocr).toHaveBeenCalledOnce();

    clock = 1000;
    expect((await store.get('u'))?.text.text).toBe('日本');
  });

  it('pauses after failing again and again (no app to read images)', async () => {
    let clock = 0;
    const ocr = vi.fn(async (): Promise<OcrResult | null> => {
      throw new Error('no native host');
    });
    const store = createImageTextStore({ ocr, analyze, maxFailures: 3, pauseMs: 5000, now: () => clock });

    for (const url of ['a', 'b', 'c', 'd']) await store.get(url);
    expect(ocr).toHaveBeenCalledTimes(3);

    clock = 5000;
    await store.get('e');
    expect(ocr).toHaveBeenCalledTimes(4);
  });

  it('does not pause for images that could not be downloaded', async () => {
    const ocr = vi.fn(async (): Promise<OcrResult | null> => {
      throw new Error('503');
    });
    const store = createImageTextStore({ ocr, analyze, maxFailures: 2, isAppFailure: () => false });

    for (const url of ['a', 'b', 'c']) await store.get(url);

    expect(ocr).toHaveBeenCalledTimes(3);
  });

  it('treats a failed analysis as a failure, not as an image without text', async () => {
    const store = createImageTextStore({ ocr: async () => JAPANESE, analyze: async () => null });

    expect(await store.get('u')).toBeNull();
    expect(store.peek('u')).toBeUndefined();
  });

  it('frees the slot when a read never finishes', async () => {
    vi.useFakeTimers();
    const ocr = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(JAPANESE);
    const store = createImageTextStore({ ocr, analyze, maxConcurrent: 1, timeoutMs: 1000 });

    const stuck = store.get('a');
    const next = store.get('b');
    await vi.advanceTimersByTimeAsync(1000);

    expect(await stuck).toBeNull();
    expect((await next)?.text.text).toBe('日本');
    vi.useRealTimers();
  });

  it('analyzes at most the given length, cutting at a paragraph', async () => {
    const lines = [
      { text: '日本語', x: 0, y: 0, width: 300, height: 40 },
      { text: '別の話', x: 0, y: 200, width: 300, height: 40 },
    ];
    const spy = vi.fn(analyze);
    const store = createImageTextStore({ ocr: async () => ({ width: 300, height: 300, lines }), analyze: spy, maxTextLength: 5 });

    await store.get('u');

    expect(spy).toHaveBeenCalledWith('日本語');
  });

  it('keeps a bounded number of results and characters', async () => {
    const store = createImageTextStore({ ocr: async () => JAPANESE, analyze, maxEntries: 2 });
    await store.get('a');
    await store.get('b');
    await store.get('c');
    expect(store.peek('a')).toBeUndefined();
    expect(store.peek('c')).not.toBeUndefined();

    const small = createImageTextStore({ ocr: async () => JAPANESE, analyze, maxChars: 3 });
    await small.get('a');
    await small.get('b');
    expect(small.peek('a')).toBeUndefined();
    expect(small.peek('b')).not.toBeUndefined();
  });
});
