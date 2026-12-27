import type { Token } from '@yomuko/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import type { Highlighter } from './highlight';
import type { Hit } from './hit';
import { POPUP_UI, startHoverTracking } from './hover';
import { fixtureAnalysis, renderFixture } from './test-helpers';
import { indexTokens } from './tokens';

function hitFor(surface: string): Hit {
  const token = fixtureAnalysis.tokens.find((t) => t.surface === surface) as Token;
  return { token, ranges: [document.createRange()] };
}

type FakeHighlighter = Highlighter & { shown: (readonly Range[] | null)[]; destroyed: boolean };

function fakeHighlighter(kind: Highlighter['kind'] = 'custom-highlight'): FakeHighlighter {
  const fake: FakeHighlighter = {
    kind,
    shown: [],
    destroyed: false,
    show(ranges) {
      fake.shown.push(ranges);
    },
    destroy() {
      fake.destroyed = true;
    },
  };
  return fake;
}

function move(target: EventTarget, x = 1, y = 1, pointerType = 'mouse'): void {
  target.dispatchEvent(
    new PointerEvent('pointermove', {
      clientX: x,
      clientY: y,
      pointerType,
      bubbles: true,
      composed: true,
    }),
  );
}

function touch(
  type: 'pointerdown' | 'pointerup' | 'pointercancel',
  target: EventTarget,
  x: number,
  y: number,
  isPrimary = true,
): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      clientX: x,
      clientY: y,
      pointerType: 'touch',
      isPrimary,
      bubbles: true,
      composed: true,
    }),
  );
}

function tap(target: EventTarget, x = 10, y = 10, { dx = 0, dy = 0 } = {}): void {
  touch('pointerdown', target, x, y);
  touch('pointerup', target, x + dx, y + dy);
}

function leaveWindow(relatedTarget: EventTarget | null = null): void {
  document.body.dispatchEvent(
    new PointerEvent('pointerout', { bubbles: true, relatedTarget, pointerType: 'mouse' }),
  );
}

let controller: AbortController;
let map: ReturnType<typeof renderFixture>;
const index = indexTokens(fixtureAnalysis.tokens);

function track(overrides: Partial<Parameters<typeof startHoverTracking>[0]> = {}) {
  const changes: (string | null)[] = [];
  const highlighter = (overrides.highlighter as FakeHighlighter | undefined) ?? fakeHighlighter();
  startHoverTracking({
    doc: document,
    map,
    index,
    signal: controller.signal,
    highlighter,
    schedule: (callback) => callback(),
    hit: () => hitFor('本'),
    onChange: (hit) => changes.push(hit?.token.surface ?? null),
    ...overrides,
  });
  return { changes, highlighter };
}

beforeEach(() => {
  map = renderFixture();
  controller = new AbortController();
});

afterEach(() => {
  controller.abort();
  vi.restoreAllMocks();
});

describe('startHoverTracking', () => {
  it('reports and highlights a word only when it changes', () => {
    const results = [hitFor('図書館'), hitFor('図書館'), null, hitFor('本')];
    const { changes, highlighter } = track({ hit: () => results.shift() ?? null });

    for (let k = 0; k < 4; k += 1) move(document.body);

    expect(changes).toEqual(['図書館', null, '本']);
    expect(highlighter.shown).toHaveLength(3);
    expect(highlighter.shown[1]).toBeNull();
  });

  it.each(['overlay', 'mixed'] as const)('redraws %s boxes for the same word (the layout may have moved)', (kind) => {
    const { changes, highlighter } = track({ highlighter: fakeHighlighter(kind) });

    move(document.body);
    move(document.body);

    expect(changes).toEqual(['本']);
    expect(highlighter.shown).toHaveLength(2);
  });

  it('redraws the current word when the window is resized', () => {
    const { highlighter } = track({ highlighter: fakeHighlighter('overlay') });
    move(document.body);

    window.dispatchEvent(new Event('resize'));

    expect(highlighter.shown).toHaveLength(2);
  });

  it('waits for an animation frame by default', async () => {
    const hit = vi.fn(() => hitFor('本'));
    track({ hit, schedule: undefined });

    move(document.body);
    expect(hit).not.toHaveBeenCalled();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

    expect(hit).toHaveBeenCalledOnce();
  });

  it('coalesces moves into one hit test per frame', () => {
    const frames: (() => void)[] = [];
    const hit = vi.fn(() => hitFor('本'));
    track({ hit, schedule: (callback) => frames.push(callback) });

    move(document.body, 1, 1);
    move(document.body, 2, 2);
    move(document.body, 3, 3);
    frames.splice(0).forEach((frame) => frame());

    expect(hit).toHaveBeenCalledOnce();
    expect(hit).toHaveBeenCalledWith(document, map, index, 3, 3);
  });

  it('ignores touch pointers', () => {
    const hit = vi.fn(() => hitFor('本'));
    track({ hit });

    move(document.body, 1, 1, 'touch');

    expect(hit).not.toHaveBeenCalled();
  });

  it('opens the word under a tap', () => {
    const hit = vi.fn(() => hitFor('本'));
    const { changes, highlighter } = track({ hit });

    tap(document.body, 10, 20);

    expect(hit).toHaveBeenCalledWith(document, map, index, 10, 20);
    expect(changes).toEqual(['本']);
    expect(highlighter.shown).toHaveLength(1);
  });

  it('closes the word when a tap lands outside any word', () => {
    const results = [hitFor('本'), null];
    const { changes } = track({ hit: () => results.shift() ?? null });

    tap(document.body);
    tap(document.body);

    expect(changes).toEqual(['本', null]);
  });

  it('treats a touch that moved as a scroll, not a tap', () => {
    const hit = vi.fn(() => hitFor('本'));
    track({ hit });

    tap(document.body, 10, 10, { dy: 30 });

    expect(hit).not.toHaveBeenCalled();
  });

  it('leaves a long press to text selection', () => {
    let now = 0;
    const hit = vi.fn(() => hitFor('本'));
    track({ hit, now: () => now });

    touch('pointerdown', document.body, 10, 10);
    now = 800;
    touch('pointerup', document.body, 10, 10);

    expect(hit).not.toHaveBeenCalled();
  });

  it('ignores a second finger and touches that the browser cancels', () => {
    const hit = vi.fn(() => hitFor('本'));
    track({ hit });

    touch('pointerdown', document.body, 10, 10, false);
    touch('pointerup', document.body, 10, 10, false);
    touch('pointerdown', document.body, 10, 10);
    touch('pointercancel', document.body, 10, 10);
    touch('pointerup', document.body, 10, 10);

    expect(hit).not.toHaveBeenCalled();
  });

  it('looks up the word where the finger lifts', () => {
    const hit = vi.fn(() => hitFor('本'));
    track({ hit });

    tap(document.body, 10, 20, { dx: 3, dy: -2 });

    expect(hit).toHaveBeenCalledWith(document, map, index, 13, 18);
  });

  it('ignores a pointer up without its touch down', () => {
    const hit = vi.fn(() => hitFor('本'));
    track({ hit });

    touch('pointerup', document.body, 10, 10);

    expect(hit).not.toHaveBeenCalled();
  });

  it('keeps the word when the popup or the toolbar is tapped', () => {
    const results = [hitFor('本'), null];
    const { changes } = track({ hit: () => results.shift() ?? null });
    const popup = document.createElement('yomuko-popup');
    popup.setAttribute(OVERLAY_ATTRIBUTE, POPUP_UI);
    const toolbar = document.createElement('div');
    toolbar.setAttribute(OVERLAY_ATTRIBUTE, 'toolbar');
    document.body.append(popup, toolbar);

    tap(document.body);
    tap(popup);
    tap(toolbar);

    expect(changes).toEqual(['本']);
  });

  it('keeps the tapped word when the finger lifts off the page', () => {
    const { changes } = track();

    tap(document.body);
    document.body.dispatchEvent(
      new PointerEvent('pointerout', { bubbles: true, relatedTarget: null, pointerType: 'touch' }),
    );

    expect(changes).toEqual(['本']);
  });

  it('keeps the current word while the pointer is over the popup', () => {
    const popup = document.createElement('yomuko-popup');
    popup.setAttribute(OVERLAY_ATTRIBUTE, POPUP_UI);
    document.body.append(popup);
    const results = [hitFor('本'), null];
    const hit = vi.fn(() => results.shift() ?? null);
    const { changes } = track({ hit });

    move(document.body);
    move(popup);

    expect(hit).toHaveBeenCalledOnce();
    expect(changes).toEqual(['本']);
  });

  it('clears the word over other UI of ours inside its closed shadow root', () => {
    const host = document.createElement('yomuko-panel');
    host.setAttribute(OVERLAY_ATTRIBUTE, '');
    const button = document.createElement('button');
    host.attachShadow({ mode: 'closed' }).append(button);
    document.body.append(host);
    const { changes } = track();

    move(document.body);
    move(button);

    expect(changes).toEqual(['本', null]);
    host.remove();
  });

  it('clears the word when the pointer leaves the window', () => {
    const { changes } = track();

    move(document.body);
    leaveWindow();

    expect(changes).toEqual(['本', null]);
  });

  it('keeps the word when the pointer only moves to another element', () => {
    const { changes } = track();

    move(document.body);
    leaveWindow(document.body);

    expect(changes).toEqual(['本']);
  });

  it('drops a pending frame when the pointer leaves the window', () => {
    const frames: (() => void)[] = [];
    const hit = vi.fn(() => hitFor('本'));
    const { changes } = track({ hit, schedule: (callback) => frames.push(callback) });

    move(document.body);
    leaveWindow();
    frames.splice(0).forEach((frame) => frame());

    expect(hit).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
  });

  it('stops tracking and removes the highlight when aborted', () => {
    const hit = vi.fn(() => hitFor('本'));
    const { highlighter } = track({ hit });

    controller.abort();
    move(document.body);

    expect(hit).not.toHaveBeenCalled();
    expect(highlighter.destroyed).toBe(true);
  });

  it('drops a frame scheduled before the abort', () => {
    const frames: (() => void)[] = [];
    const hit = vi.fn(() => hitFor('本'));
    track({ hit, schedule: (callback) => frames.push(callback) });

    move(document.body);
    controller.abort();
    frames.splice(0).forEach((frame) => frame());

    expect(hit).not.toHaveBeenCalled();
  });

  it('creates nothing when the signal is already aborted', () => {
    controller.abort();

    startHoverTracking({
      doc: document,
      map,
      index,
      signal: controller.signal,
      onChange: () => {},
    });

    expect(document.querySelector('yomuko-highlight')).toBeNull();
    expect(document.querySelector(`style[${OVERLAY_ATTRIBUTE}]`)).toBeNull();
  });
});
