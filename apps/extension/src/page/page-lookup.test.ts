import type { Analysis, Token } from '@yomuko/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Highlighter } from '../hit-test/highlight';
import type { Hit } from '../hit-test/hit';
import type { TokenIndex } from '../hit-test/tokens';
import type { PopupModel } from '../popup/model';
import type { Popup } from '../popup/popup';
import type { TextMap } from '../text/text-map';
import { MAX_WINDOW, blockFor, startPageLookup, textWindow } from './page-lookup';

function token(i: number, start: number, surface: string): Token {
  return {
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
  };
}

function analysisOf(text: string): Analysis {
  return {
    analysisId: 'local',
    dict: {},
    gloss: null,
    glossStatus: 'disabled',
    sentences: [{ s: 0, start: 0, end: text.length }],
    tokens: [token(0, 0, text.slice(0, 2))],
  };
}

function fakePopup() {
  const shown: PopupModel[] = [];
  const popup: Popup & { shown: PopupModel[]; hidden: number; destroyed: boolean } = {
    host: document.createElement('yomuko-popup'),
    root: document.createElement('div').attachShadow({ mode: 'open' }),
    shown,
    hidden: 0,
    destroyed: false,
    show: (model) => void shown.push(model),
    update: () => {},
    move: () => {},
    hide: () => void (popup.hidden += 1),
    isOpen: () => shown.length > 0 && popup.hidden === 0,
    destroy: () => void (popup.destroyed = true),
  };
  return popup;
}

function fakeHighlighter() {
  const highlighter: Highlighter & { shown: (readonly Range[] | null)[]; destroyed: boolean } = {
    kind: 'custom-highlight',
    shown: [],
    destroyed: false,
    show: (ranges) => void highlighter.shown.push(ranges),
    destroy: () => void (highlighter.destroyed = true),
  };
  return highlighter;
}

function touch(type: 'pointerdown' | 'pointerup', target: EventTarget, x = 10, y = 10, pointerType = 'touch') {
  target.dispatchEvent(
    new PointerEvent(type, { clientX: x, clientY: y, pointerType, isPrimary: true, bubbles: true, composed: true }),
  );
}

function tap(target: EventTarget, x = 10, y = 10) {
  touch('pointerdown', target, x, y);
  touch('pointerup', target, x, y);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function click(target: EventTarget): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(event);
  return event;
}

let controller: AbortController;

beforeEach(() => {
  controller = new AbortController();
  document.body.innerHTML =
    '<p id="a">日本語の文です。</p><p id="b">別の段落。</p><p><a href="#x">リンク</a></p>';
});

afterEach(() => {
  controller.abort();
  vi.restoreAllMocks();
});

function setup(overrides: Partial<Parameters<typeof startPageLookup>[0]> = {}) {
  const popup = fakePopup();
  const highlighter = fakeHighlighter();
  const analyze = vi.fn(async (text: string) => analysisOf(text));
  let caretNode: Node | null = document.querySelector('#a')?.firstChild ?? null;
  const hits: { map: TextMap; index: TokenIndex }[] = [];
  const hit = vi.fn((_doc: Document, map: TextMap, index: TokenIndex): Hit | null => {
    hits.push({ map, index });
    const first = index.words[0];
    return first ? { token: first, ranges: [document.createRange()] } : null;
  });
  let enabled = true;
  startPageLookup({
    doc: document,
    signal: controller.signal,
    analyze,
    isEnabled: () => enabled,
    popup,
    highlighter,
    caret: () => (caretNode ? { node: caretNode, offset: 0 } : null),
    hit,
    anchorOf: () => DOMRect.fromRect({ x: 0, y: 0, width: 10, height: 10 }),
    hoverDelayMs: 0,
    trusted: () => true, // 테스트의 이벤트는 isTrusted가 false다
    ...overrides,
  });
  return {
    popup,
    highlighter,
    analyze,
    hit,
    hits,
    setCaret: (node: Node) => (caretNode = node),
    disable: () => (enabled = false),
  };
}

describe('startPageLookup', () => {
  it('analyzes the tapped paragraph on the device and shows the word under the finger', async () => {
    const { popup, highlighter, analyze, hits } = setup();

    tap(document.querySelector('#a')!);
    await settle();

    expect(analyze).toHaveBeenCalledWith('日本語の文です。');
    expect(hits[0]!.map.text).toBe('日本語の文です。');
    expect(popup.shown.map((model) => model.surface)).toEqual(['日本']);
    expect(highlighter.shown).toHaveLength(1);
  });

  it('analyzes each paragraph once while it stays the same', async () => {
    const { analyze, setCaret } = setup();

    tap(document.querySelector('#a')!);
    await settle();
    tap(document.querySelector('#a')!);
    await settle();
    setCaret(document.querySelector('#b')!.firstChild!);
    tap(document.querySelector('#b')!);
    await settle();

    expect(analyze.mock.calls.map(([text]) => text)).toEqual(['日本語の文です。', '別の段落。']);
  });

  it('analyzes again after the paragraph text changes', async () => {
    const { analyze } = setup();

    tap(document.querySelector('#a')!);
    await settle();
    document.querySelector('#a')!.firstChild!.textContent = '新しい文。';
    tap(document.querySelector('#a')!);
    await settle();

    expect(analyze.mock.calls.map(([text]) => text)).toEqual(['日本語の文です。', '新しい文。']);
  });

  it('leaves taps on buttons and form controls to the page and closes the card', async () => {
    document.body.insertAdjacentHTML('beforeend', '<p><button id="go">送信する</button></p>');
    const { popup, analyze, setCaret } = setup();
    tap(document.querySelector('#a')!);
    await settle();

    const button = document.querySelector('#go')!;
    setCaret(button.firstChild!);
    tap(button);
    await settle();

    expect(analyze).toHaveBeenCalledOnce();
    expect(popup.hidden).toBe(1);
  });

  it('shows the meaning of Japanese link text first and follows the link on a second tap', async () => {
    const { popup, analyze, setCaret } = setup();
    const link = document.querySelector('a')!;
    setCaret(link.firstChild!);

    tap(link);
    const first = click(link);
    await settle();
    tap(link);
    const second = click(link);

    expect(first.defaultPrevented).toBe(true);
    expect(analyze).toHaveBeenCalledWith('リンク');
    expect(popup.shown).toHaveLength(1);
    expect(second.defaultPrevented).toBe(false);
  });

  it('follows the link on the second tap even when Safari dropped the first click', async () => {
    const { setCaret } = setup();
    const link = document.querySelector('a')!;
    setCaret(link.firstChild!);

    tap(link); // iOS가 화면이 바뀐 탭의 click을 보내지 않는 경우
    await settle();
    tap(link);
    const second = click(link);

    expect(second.defaultPrevented).toBe(false);
  });

  it('lets links without Japanese under the finger work right away', async () => {
    document.body.innerHTML = '<p><a href="#x">Read more</a></p>';
    const { analyze, setCaret } = setup();
    const link = document.querySelector('a')!;
    setCaret(link.firstChild!);

    tap(link);
    const event = click(link);
    await settle();

    expect(event.defaultPrevented).toBe(false);
    expect(analyze).not.toHaveBeenCalled();
  });

  it('closes the card when a tap lands outside any word', async () => {
    const { popup, highlighter } = setup({ hit: () => null });

    tap(document.querySelector('#a')!);
    await settle();

    expect(popup.shown).toEqual([]);
    expect(popup.hidden).toBe(1);
    expect(highlighter.shown).toEqual([null]);
  });

  it('skips paragraphs without Japanese', async () => {
    document.body.innerHTML = '<p id="a">Hello world</p>';
    const { analyze } = setup();

    tap(document.querySelector('#a')!);
    await settle();

    expect(analyze).not.toHaveBeenCalled();
  });

  it('does nothing while the dictionary is switched off', async () => {
    const { analyze, disable } = setup();
    disable();

    tap(document.querySelector('#a')!);
    await settle();

    expect(analyze).not.toHaveBeenCalled();
  });

  it('drops a slow answer when another tap came after it', async () => {
    const answers: ((analysis: Analysis) => void)[] = [];
    const { popup, setCaret } = setup({
      analyze: (text) => new Promise((resolve) => answers.push(() => resolve(analysisOf(text)))),
    });

    tap(document.querySelector('#a')!);
    setCaret(document.querySelector('#b')!.firstChild!);
    tap(document.querySelector('#b')!);
    answers[1]!(analysisOf(''));
    await settle();
    answers[0]!(analysisOf(''));
    await settle();

    expect(popup.shown.map((model) => model.surface)).toEqual(['別の']);
  });

  it('looks up the word under the mouse after it rests', async () => {
    vi.useFakeTimers();
    const { popup } = setup({ hoverDelayMs: 100 });

    touch('pointermove' as never, document.querySelector('#a')!, 10, 10, 'mouse');
    await vi.advanceTimersByTimeAsync(50);
    expect(popup.shown).toEqual([]);
    await vi.advanceTimersByTimeAsync(60);

    expect(popup.shown).toHaveLength(1);
    vi.useRealTimers();
  });

  it('ignores pointer events made up by the page', async () => {
    vi.useFakeTimers();
    const { popup, analyze } = setup({ trusted: (event) => event.isTrusted });

    touch('pointermove' as never, document.querySelector('#a')!, 10, 10, 'mouse');
    tap(document.querySelector('#a')!);
    await vi.advanceTimersByTimeAsync(10);

    expect(analyze).not.toHaveBeenCalled();
    expect(popup.shown).toEqual([]);
    vi.useRealTimers();
  });

  it('closes on Escape and cleans up when aborted', async () => {
    const { popup, highlighter } = setup();
    tap(document.querySelector('#a')!);
    await settle();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    controller.abort();

    expect(popup.hidden).toBe(1);
    expect(popup.destroyed).toBe(true);
    expect(highlighter.destroyed).toBe(true);
  });
});

describe('startPageLookup with image text', () => {
  function imageHit(surface = '新聞') {
    const token = { ...analysisOf(surface).tokens[0]!, surface };
    return {
      token,
      analysis: analysisOf(surface),
      rects: () => [DOMRect.fromRect({ x: 5, y: 5, width: 40, height: 20 })],
    };
  }

  function fakeBoxes() {
    const boxes = {
      shown: [] as (readonly DOMRectReadOnly[] | null)[],
      destroyed: false,
      show: (rects: readonly DOMRectReadOnly[] | null) => void boxes.shown.push(rects),
      destroy: () => void (boxes.destroyed = true),
    };
    return boxes;
  }

  it('shows the word under the pointer in an image before looking at page text', async () => {
    const boxes = fakeBoxes();
    const hitAt = vi.fn(async () => imageHit());
    const { popup, analyze, highlighter } = setup({
      images: { hitAt, japaneseAt: () => true },
      boxes,
    });

    tap(document.querySelector('#a')!, 30, 40);
    await settle();

    expect(hitAt).toHaveBeenCalledWith(30, 40, { wait: true });
    expect(popup.shown.map((model) => model.surface)).toEqual(['新聞']);
    expect(boxes.shown.at(-1)).toEqual([DOMRect.fromRect({ x: 5, y: 5, width: 40, height: 20 })]);
    expect(highlighter.shown.at(-1) ?? null).toBeNull();
    expect(analyze).not.toHaveBeenCalled();
  });

  it('falls back to page text when there is no image word under the pointer', async () => {
    const boxes = fakeBoxes();
    const { popup } = setup({ images: { hitAt: async () => null, japaneseAt: () => false }, boxes });

    tap(document.querySelector('#a')!);
    await settle();

    expect(popup.shown.map((model) => model.surface)).toEqual(['日本']);
    expect(boxes.shown.at(-1) ?? null).toBeNull();
  });

  it('holds back a link only when a read image has Japanese under the finger', async () => {
    document.body.innerHTML = '<p><a href="#x"><img alt=""></a></p>';
    const link = document.querySelector('a')!;
    const japaneseAt = vi.fn(() => true);
    setup({ images: { hitAt: async () => imageHit(), japaneseAt }, boxes: fakeBoxes() });

    tap(link);
    const first = click(link);
    await settle();

    expect(first.defaultPrevented).toBe(true);
    japaneseAt.mockReturnValue(false);
    tap(link, 200, 200);
    expect(click(link).defaultPrevented).toBe(false);
  });

  it('moves the image highlight with the page and clears it when aborted', async () => {
    const boxes = fakeBoxes();
    setup({ images: { hitAt: async () => imageHit(), japaneseAt: () => true }, boxes });
    tap(document.querySelector('#a')!);
    await settle();

    document.dispatchEvent(new Event('scroll'));
    controller.abort();

    expect(boxes.shown).toHaveLength(2);
    expect(boxes.destroyed).toBe(true);
  });

  it('closes the card when the image leaves the page', async () => {
    let connected = true;
    const hit = { ...imageHit(), rects: () => (connected ? imageHit().rects() : []) };
    const { popup } = setup({ images: { hitAt: async () => hit, japaneseAt: () => true }, boxes: fakeBoxes() });
    tap(document.querySelector('#a')!);
    await settle();

    connected = false;
    document.dispatchEvent(new Event('scroll'));

    expect(popup.hidden).toBe(1);
  });
});

describe('blockFor', () => {
  it('returns the closest block element of a text node', () => {
    document.body.innerHTML = '<div><p>本文<span>強調</span></p></div>';

    expect(blockFor(document.querySelector('span')!.firstChild!)?.localName).toBe('p');
  });

  it('ignores our own overlay elements', () => {
    document.body.innerHTML = '<div data-yomuko="popup"><p>カード</p></div>';

    expect(blockFor(document.querySelector('p')!.firstChild!)).toBeNull();
  });
});

describe('textWindow', () => {
  it('keeps short paragraphs whole', () => {
    expect(textWindow('短い文。', 2)).toEqual({ start: 0, end: 4 });
  });

  it('cuts long paragraphs at sentence ends around the offset', () => {
    const sentence = 'あ'.repeat(99) + '。';
    const text = sentence.repeat(30); // 3000자
    const { start, end } = textWindow(text, 1500);

    expect(end - start).toBeLessThanOrEqual(MAX_WINDOW);
    expect(start).toBeLessThanOrEqual(1500);
    expect(end).toBeGreaterThan(1500);
    expect(text[start - 1]).toBe('。');
    expect(text[end - 1]).toBe('。');
  });
});
