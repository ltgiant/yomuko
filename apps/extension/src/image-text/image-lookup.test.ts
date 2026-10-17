import type { Analysis } from '@yomuko/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { indexTokens } from '../hit-test/tokens';
import { buildImageText } from './layout';
import { createImageLookup, imageUrl, isReadableImage, watchImages } from './image-lookup';
import type { ImageTextEntry, ImageTextStore } from './store';

function entry(): ImageTextEntry {
  const text = buildImageText({
    width: 400,
    height: 100,
    lines: [
      {
        text: '新聞を読む',
        x: 0,
        y: 0,
        width: 400,
        height: 100,
        chars: [...'新聞を読む'].map((t, k) => ({ t, x: k * 80, y: 0, width: 80, height: 100 })),
      },
    ],
  });
  const token = (i: number, start: number, surface: string) => ({
    i,
    start,
    end: start + surface.length,
    surface,
    lemma: surface,
    reading: surface,
    pos: ['名詞'],
    dictIds: [],
    hanja: [],
    parts: [],
  });
  const analysis: Analysis = {
    analysisId: 'local',
    dict: {},
    gloss: null,
    glossStatus: 'disabled',
    sentences: [],
    tokens: [token(0, 0, '新聞'), token(1, 2, 'を'), token(2, 3, '読む')],
  };
  return { text, analysis, index: indexTokens(analysis.tokens) };
}

function fakeStore(ready: ImageTextEntry | null | undefined = entry()) {
  const get = vi.fn(async (_url: string) => ready ?? null);
  const cancel = vi.fn();
  const store: ImageTextStore = { get, peek: () => ready, cancel };
  return { store, get, cancel };
}

let img: HTMLImageElement;

beforeEach(() => {
  document.body.innerHTML = '<a href="#x"><img src="https://example.com/a.png"></a>';
  img = document.querySelector('img')!;
  Object.defineProperties(img, {
    complete: { value: true, configurable: true },
    naturalWidth: { value: 400 },
    naturalHeight: { value: 100 },
  });
  // 화면에 200×50으로 그려져 있다 (원본의 절반)
  img.getBoundingClientRect = () => DOMRect.fromRect({ x: 10, y: 20, width: 200, height: 50 });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function lookup(store: ImageTextStore, enabled = true, overrides: Partial<Parameters<typeof createImageLookup>[0]> = {}) {
  return createImageLookup({
    doc: document,
    store,
    isEnabled: () => enabled,
    // 브라우저처럼 위에 그려진 것부터 (이미지, 그다음 감싼 링크)
    elementsAt: () => [img, img.parentElement!],
    textAt: () => false,
    ...overrides,
  });
}

describe('createImageLookup', () => {
  it('finds the word under the pointer in an image', async () => {
    const { store } = fakeStore();

    const hit = await lookup(store).hitAt(10 + 130, 40, { wait: false }); // 원본 x=260 → 「読」

    expect(hit?.token.surface).toBe('読む');
    expect(hit?.rects()).toEqual([DOMRect.fromRect({ x: 130, y: 20, width: 80, height: 50 })]);
  });

  it('follows the image when it moves (scrolling)', async () => {
    const { store } = fakeStore();
    const hit = await lookup(store).hitAt(20, 40, { wait: false });

    img.getBoundingClientRect = () => DOMRect.fromRect({ x: 10, y: -80, width: 200, height: 50 });

    expect(hit?.rects()).toEqual([DOMRect.fromRect({ x: 10, y: -80, width: 80, height: 50 })]);
  });

  it('waits for the text when asked and the image is not read yet', async () => {
    const { store, get } = fakeStore();
    const notYet: ImageTextStore = { get, peek: () => undefined, cancel: vi.fn() };

    expect(await lookup(notYet).hitAt(20, 40, { wait: false })).toBeNull();
    expect((await lookup(notYet).hitAt(20, 40, { wait: true }))?.token.surface).toBe('新聞');
    expect(get).toHaveBeenCalledWith('https://example.com/a.png', { urgent: true });
    void store;
  });

  it('tells synchronously whether Japanese text of a read image is under the pointer', () => {
    const { store } = fakeStore();

    expect(lookup(store).japaneseAt(20, 40)).toBe(true);
    expect(lookup(store).japaneseAt(20, 300)).toBe(false);
    const notRead: ImageTextStore = { get: vi.fn(), peek: () => undefined, cancel: vi.fn() };
    expect(lookup(notRead).japaneseAt(20, 40)).toBe(false);
  });

  it('lets page text drawn over the image win, but sees through empty covers', async () => {
    const { store } = fakeStore();
    const caption = document.createElement('div');
    document.body.append(caption);
    const covered = (textAt: boolean) =>
      lookup(store, true, { elementsAt: () => [caption, img, img.parentElement!], textAt: () => textAt });

    expect(await covered(true).hitAt(20, 40, { wait: true })).toBeNull();
    expect(covered(true).japaneseAt(20, 40)).toBe(false);
    expect((await covered(false).hitAt(20, 40, { wait: true }))?.token.surface).toBe('新聞');
  });

  it('asks for the image under the pointer ahead of images read in advance', async () => {
    const { store, get } = fakeStore(undefined);

    await lookup(store).hitAt(20, 40, { wait: true });

    expect(get).toHaveBeenCalledWith('https://example.com/a.png', { urgent: true });
  });

  it('does nothing while switched off', async () => {
    const { store } = fakeStore();

    expect(await lookup(store, false).hitAt(20, 40, { wait: true })).toBeNull();
    expect(lookup(store, false).japaneseAt(20, 40)).toBe(false);
  });
});

describe('isReadableImage', () => {
  it('accepts loaded raster images big enough to hold text', () => {
    expect(isReadableImage(img)).toBe(true);
    expect(imageUrl(img)).toBe('https://example.com/a.png');
  });

  it.each([
    ['an icon', { naturalWidth: 24, naturalHeight: 24 }],
    ['an SVG', { currentSrc: 'https://example.com/logo.svg' }],
    ['a blob URL', { currentSrc: 'blob:https://example.com/1' }],
    ['a data URL', { currentSrc: 'data:image/png;base64,AAAA' }],
    ['a very long URL', { currentSrc: `https://example.com/${'a'.repeat(5000)}.png` }],
    ['an image still loading', { complete: false }],
  ])('skips %s', (_name, props) => {
    const other = document.createElement('img');
    Object.defineProperties(other, {
      complete: { value: true },
      naturalWidth: { value: 400 },
      naturalHeight: { value: 100 },
      currentSrc: { value: 'https://example.com/b.png' },
      ...Object.fromEntries(Object.entries(props).map(([k, v]) => [k, { value: v }])),
    });
    other.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 50 });

    expect(isReadableImage(other)).toBe(false);
  });
});

describe('watchImages', () => {
  function stubObserver() {
    const observed: Element[] = [];
    const unobserved: Element[] = [];
    let callback: IntersectionObserverCallback = () => {};
    let disconnected = false;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: IntersectionObserverCallback) {
          callback = cb;
        }
        observe(el: Element) {
          observed.push(el);
        }
        unobserve(el: Element) {
          unobserved.push(el);
        }
        disconnect() {
          disconnected = true;
        }
      },
    );
    const report = (target: Element, isIntersecting: boolean) =>
      callback([{ isIntersecting, target } as unknown as IntersectionObserverEntry], {} as never);
    return { observed, unobserved, report, disconnected: () => disconnected };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads images as they come near the screen and withdraws them when they leave', () => {
    const io = stubObserver();
    const { store, get, cancel } = fakeStore();
    const controller = new AbortController();

    watchImages({ doc: document, store, signal: controller.signal, isEnabled: () => true });
    io.report(img, true);
    io.report(img, false);

    expect(io.observed).toEqual([img]);
    expect(get).toHaveBeenCalledWith('https://example.com/a.png');
    expect(cancel).toHaveBeenCalledWith('https://example.com/a.png');
    controller.abort();
    expect(io.disconnected()).toBe(true);
  });

  it('reads nothing while switched off', () => {
    const io = stubObserver();
    const { store, get } = fakeStore();

    watchImages({ doc: document, store, signal: new AbortController().signal, isEnabled: () => false });
    io.report(img, true);

    expect(get).not.toHaveBeenCalled();
  });

  it('waits for an image to finish loading, listening only once', () => {
    const io = stubObserver();
    const { store, get } = fakeStore();
    let complete = false;
    Object.defineProperty(img, 'complete', { get: () => complete });
    const listen = vi.spyOn(img, 'addEventListener');

    watchImages({ doc: document, store, signal: new AbortController().signal, isEnabled: () => true });
    io.report(img, true);
    io.report(img, true);
    expect(listen).toHaveBeenCalledOnce();
    expect(get).not.toHaveBeenCalled();

    complete = true;
    img.dispatchEvent(new Event('load'));
    expect(get).toHaveBeenCalledWith('https://example.com/a.png');
  });

  it('follows images added to and removed from the page', async () => {
    const io = stubObserver();
    const { store, cancel } = fakeStore();
    watchImages({ doc: document, store, signal: new AbortController().signal, isEnabled: () => true });

    const added = document.createElement('div');
    added.innerHTML = '<img src="https://example.com/c.png">';
    document.body.append(added);
    await vi.waitFor(() => expect(io.observed).toContain(added.firstChild));

    added.remove();
    await vi.waitFor(() => expect(io.unobserved).toContain(added.firstChild));
    expect(cancel).toHaveBeenCalledWith('https://example.com/c.png');
  });
});
