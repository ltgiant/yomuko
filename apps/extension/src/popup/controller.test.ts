import type { Analysis, Token } from '@yomuko/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Highlighter } from '../hit-test/highlight';
import type { Hit } from '../hit-test/hit';
import { type HoverOptions, startHoverTracking } from '../hit-test/hover';
import { fixtureAnalysis, rect, renderFixture } from '../hit-test/test-helpers';
import { type DictionaryPopupOptions, startDictionaryPopup } from './controller';
import type { PopupModel } from './model';
import { type Popup, createPopup } from './popup';

type FakePopup = Popup & {
  shown: PopupModel[];
  updated: PopupModel[];
  moved: DOMRectReadOnly[];
  destroyed: boolean;
};

function fakePopup(): FakePopup {
  const host = document.createElement('yomuko-popup');
  document.documentElement.append(host);
  let open = false;
  const fake: FakePopup = {
    host,
    root: host.attachShadow({ mode: 'open' }),
    shown: [],
    updated: [],
    moved: [],
    destroyed: false,
    show(model) {
      open = true;
      fake.shown.push(model);
    },
    update(model) {
      if (open) fake.updated.push(model);
    },
    move(anchor) {
      fake.moved.push(anchor);
    },
    hide() {
      open = false;
    },
    isOpen: () => open,
    destroy() {
      fake.destroyed = true;
      host.remove();
    },
  };
  return fake;
}

function hitFor(surface: string): Hit {
  const token = fixtureAnalysis.tokens.find((t) => t.surface === surface) as Token;
  return { token, ranges: [document.createRange()] };
}

const VISIBLE = rect(10, 10, 30, 20);
let controller: AbortController;
let popup: FakePopup;
let emit: (hit: Hit | null) => void;
let anchor: DOMRectReadOnly;

function start(options: Partial<DictionaryPopupOptions> = {}) {
  return startDictionaryPopup({
    doc: document,
    map: renderFixture(),
    analysis: fixtureAnalysis,
    signal: controller.signal,
    creditsUrl: 'https://yomuko.example/credits',
    popup,
    closeDelayMs: 100,
    openDelayMs: 0,
    anchorOf: () => anchor,
    schedule: (callback) => callback(),
    track: (hover: HoverOptions) => {
      emit = hover.onChange;
    },
    ...options,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  controller = new AbortController();
  popup = fakePopup();
  anchor = VISIBLE;
});

afterEach(() => {
  controller.abort();
  vi.useRealTimers();
  vi.restoreAllMocks();
  popup.host.remove();
});

describe('startDictionaryPopup', () => {
  it('opens the popup for the word under the pointer', () => {
    start();

    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    expect(popup.shown.map((model) => model.surface)).toEqual(['図書館']);
    expect(popup.isOpen()).toBe(true);
  });

  it('waits briefly before opening so skimming a line does not flash cards', () => {
    start({ openDelayMs: 80 });

    emit(hitFor('図書館'));
    vi.advanceTimersByTime(50);
    emit(hitFor('本'));
    vi.advanceTimersByTime(50);
    expect(popup.shown).toHaveLength(0);
    vi.advanceTimersByTime(30);

    expect(popup.shown.map((model) => model.surface)).toEqual(['本']);
  });

  it('does not open when the pointer leaves before the delay', () => {
    start({ openDelayMs: 80 });

    emit(hitFor('図書館'));
    emit(null);
    vi.advanceTimersByTime(500);

    expect(popup.shown).toHaveLength(0);
  });

  it('does not rebuild the card when the same word comes back', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    emit(null);
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(500);

    expect(popup.shown).toHaveLength(1);
    expect(popup.isOpen()).toBe(true);
  });

  it('closes a little after the pointer leaves the word', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    emit(null);
    vi.advanceTimersByTime(99);
    expect(popup.isOpen()).toBe(true);
    vi.advanceTimersByTime(1);

    expect(popup.isOpen()).toBe(false);
  });

  it('switches words without closing in between', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);
    emit(null);
    emit(hitFor('本'));
    vi.advanceTimersByTime(500);

    expect(popup.isOpen()).toBe(true);
    expect(popup.shown.at(-1)?.surface).toBe('本');
  });

  it('stays open while the pointer is over the card and closes after leaving it', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);
    emit(null);

    popup.host.dispatchEvent(new PointerEvent('pointerenter'));
    vi.advanceTimersByTime(500);
    expect(popup.isOpen()).toBe(true);

    popup.host.dispatchEvent(new PointerEvent('pointerleave'));
    vi.advanceTimersByTime(100);
    expect(popup.isOpen()).toBe(false);
  });

  it('stays open when the pointer leaves the card back onto its word', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);
    popup.host.dispatchEvent(new PointerEvent('pointerenter'));

    popup.host.dispatchEvent(new PointerEvent('pointerleave')); // 추적은 같은 단어를 유지 중
    vi.advanceTimersByTime(500);

    expect(popup.isOpen()).toBe(true);
  });

  it('closes on Escape over the word and keeps it closed until another word', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(popup.isOpen()).toBe(false);
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);
    expect(popup.isOpen()).toBe(false);

    emit(hitFor('本'));
    vi.advanceTimersByTime(0);
    expect(popup.isOpen()).toBe(true);
  });

  it('reopens the word after Escape was pressed over the card', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);
    emit(null);
    popup.host.dispatchEvent(new PointerEvent('pointerenter'));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    expect(popup.isOpen()).toBe(true);
  });

  it('lets Escape through when the popup is closed', () => {
    start();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    document.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(false);
  });

  it('follows the word on scroll and resize, closing when it leaves the screen', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    anchor = rect(10, 60, 30, 20);
    document.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    expect(popup.moved).toEqual([anchor, anchor]);

    anchor = rect(10, -200, 30, 20);
    document.dispatchEvent(new Event('scroll'));
    expect(popup.isOpen()).toBe(false);
  });

  it('closes instead of jumping to the corner when the word ranges collapsed', () => {
    start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    anchor = new DOMRect();
    window.dispatchEvent(new Event('resize'));

    expect(popup.isOpen()).toBe(false);
  });

  it('does not open for a word without a visible box', () => {
    start();
    anchor = new DOMRect();

    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    expect(popup.shown).toHaveLength(0);
  });

  it('updates the open card in place when the gloss arrives, skipping identical content', () => {
    const handle = start({ analysis: { ...fixtureAnalysis, glossStatus: 'pending' } });
    const library = hitFor('図書館');
    emit(library);
    vi.advanceTimersByTime(0);

    handle.setAnalysis({ ...fixtureAnalysis, glossStatus: 'pending' });
    handle.setAnalysis({
      ...fixtureAnalysis,
      glossStatus: 'ready',
      gloss: { tokens: [{ i: library.token.i, meaningKo: '도서관' }], sentences: [], grammar: [] },
    });

    expect(popup.shown).toHaveLength(1);
    expect(popup.updated.map((model) => model.context?.meaning)).toEqual(['도서관']);
  });

  it('only stores a new analysis while closed', () => {
    const handle = start();

    handle.setAnalysis({ ...fixtureAnalysis, glossStatus: 'pending' });
    emit(hitFor('本'));
    vi.advanceTimersByTime(0);

    expect(popup.updated).toHaveLength(0);
    expect(popup.shown[0]?.contextStatus).toBe('pending');
  });

  it('removes the popup and stops everything when aborted', () => {
    const handle = start();
    emit(hitFor('図書館'));
    vi.advanceTimersByTime(0);

    controller.abort();
    emit(null);
    vi.advanceTimersByTime(500);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new Event('scroll'));
    handle.setAnalysis({ ...fixtureAnalysis, glossStatus: 'pending' });

    expect(popup.destroyed).toBe(true);
    expect(popup.shown).toHaveLength(1);
    expect(popup.updated).toHaveLength(0);
    expect(popup.moved).toHaveLength(0);
  });

  it('cleans up a given popup and tracks nothing with an already aborted signal', () => {
    controller.abort();
    const track = vi.fn();

    start({ track });

    expect(track).not.toHaveBeenCalled();
    expect(popup.destroyed).toBe(true);
  });

  it('keeps the word while the pointer moves over the real popup (closed shadow root)', () => {
    const realPopup = createPopup(document, { creditsUrl: 'https://yomuko.example/credits' });
    const highlighter: Highlighter = { kind: 'custom-highlight', show: () => {}, destroy: () => {} };
    const results: (Hit | null)[] = [hitFor('図書館')];
    const hit = vi.fn(() => results.shift() ?? null);
    start({
      popup: realPopup,
      track: (hover) =>
        startHoverTracking({ ...hover, highlighter, hit, schedule: (callback) => callback() }),
    });

    document.body.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, composed: true, pointerType: 'mouse' }),
    );
    vi.advanceTimersByTime(0);
    realPopup.host.dispatchEvent(new PointerEvent('pointerenter'));
    realPopup.host.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, composed: true, pointerType: 'mouse' }),
    );
    vi.advanceTimersByTime(500);

    expect(hit).toHaveBeenCalledOnce();
    expect(realPopup.isOpen()).toBe(true);
  });

  it('builds a real popup, hover tracking and anchors by default', () => {
    startDictionaryPopup({
      doc: document,
      map: renderFixture(),
      analysis: fixtureAnalysis,
      signal: controller.signal,
      creditsUrl: 'https://yomuko.example/credits',
    });

    expect(document.querySelectorAll('yomuko-popup')).toHaveLength(2); // 가짜 + 실제
    controller.abort();
    expect(document.querySelectorAll('yomuko-popup')).toHaveLength(1);
  });

  it('anchors to the union of the word ranges by default', () => {
    const shows: DOMRectReadOnly[] = [];
    start({
      anchorOf: undefined,
      popup: { ...popup, show: (_model, at) => void shows.push(at) },
    });
    const range = document.createRange();
    vi.spyOn(range, 'getBoundingClientRect').mockReturnValue(rect(10, 20, 30, 40));
    const other = document.createRange();
    vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(rect(5, 70, 10, 10));

    emit({ ...hitFor('図書館'), ranges: [range, other] });
    vi.advanceTimersByTime(0);

    expect([shows[0]!.left, shows[0]!.top, shows[0]!.right, shows[0]!.bottom]).toEqual([
      5, 20, 40, 80,
    ]);
  });
});

describe('analysis contract', () => {
  it('keeps using the initial tokens (only the gloss may change)', () => {
    const handle = start();
    const changed: Analysis = { ...fixtureAnalysis, tokens: [] };

    handle.setAnalysis(changed);
    emit(hitFor('本'));
    vi.advanceTimersByTime(0);

    expect(popup.shown[0]?.surface).toBe('本');
  });
});
