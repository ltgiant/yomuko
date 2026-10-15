import type { Analysis } from '@yomuko/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFuriganaToolbar } from '../furigana/toolbar';
import type { Highlighter } from '../hit-test/highlight';
import { fixtureAnalysis, renderFixture } from '../hit-test/test-helpers';
import { buildTextMap, isTextMapCurrent } from '../text/text-map';
import { startTranslation } from './controller';

const ready: Analysis = {
  ...fixtureAnalysis,
  glossStatus: 'ready',
  gloss: {
    tokens: [],
    sentences: [
      { s: 0, translationKo: '동네 도서관에서 새 서비스가 시작된다' },
      { s: 1, translationKo: '도쿄의 동네 도서관에서 새 서비스가 시작되었습니다.' },
      { s: 2, translationKo: '책을 빌리는 사람은 스마트폰으로 예약할 수 있습니다.' },
      { s: 3, translationKo: '야마다 하나코 씨는 이야기하고 있습니다.' },
    ],
    grammar: [],
  },
};

function fakeHighlighter(): Highlighter & { shown: (readonly Range[] | null)[]; destroyed: boolean } {
  const fake = {
    kind: 'custom-highlight' as const,
    shown: [] as (readonly Range[] | null)[],
    destroyed: false,
    show(ranges: readonly Range[] | null) {
      fake.shown.push(ranges);
    },
    destroy() {
      fake.destroyed = true;
    },
  };
  return fake;
}

const pressT = () =>
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key: 't', code: 'KeyT', bubbles: true, composed: true }),
  );
const blocks = () => [...document.querySelectorAll('yomuko-translation')];
const notice = () => document.querySelector('yomuko-translation-notice')?.shadowRoot ?? null;

let controller: AbortController;
let map: ReturnType<typeof renderFixture>;
let toolbar: ReturnType<typeof createFuriganaToolbar>;
let highlighter: ReturnType<typeof fakeHighlighter>;

function start(analysis: Analysis = ready, onRetry = vi.fn()) {
  const handle = startTranslation({
    doc: document,
    map,
    analysis,
    signal: controller.signal,
    toolbar,
    highlighter,
    onRetry,
    shadowMode: 'open',
  });
  return { handle, onRetry };
}

const toggleButton = () =>
  toolbar.root.querySelector<HTMLButtonElement>('button[data-toggle="번역"]')!;

beforeEach(() => {
  map = renderFixture();
  controller = new AbortController();
  toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect: () => {} });
  highlighter = fakeHighlighter();
});

afterEach(() => {
  controller.abort();
  toolbar.destroy();
});

describe('startTranslation', () => {
  it('starts off and inserts one block after each paragraph with t', () => {
    start();
    expect(blocks()).toHaveLength(0);
    expect(toggleButton().getAttribute('aria-pressed')).toBe('false');

    pressT();

    expect(blocks()).toHaveLength(4);
    expect(blocks()[0]!.previousElementSibling?.localName).toBe('h1');
    expect(blocks()[1]!.previousElementSibling?.localName).toBe('p');
    expect(toggleButton().getAttribute('aria-pressed')).toBe('true');
  });

  it('never changes the original article or the text sent for analysis', () => {
    const before = document.querySelector('#js-article-body')!.innerHTML;
    const title = document.querySelector('h1')!.innerHTML;
    start();

    pressT();
    expect(isTextMapCurrent(map)).toBe(true);
    expect(buildTextMap(map.roots).text).toBe(map.text); // 분석 캐시 키가 그대로다
    pressT();

    expect(document.querySelector('#js-article-body')!.innerHTML).toBe(before);
    expect(document.querySelector('h1')!.innerHTML).toBe(title);
  });

  it('announces when translations appear', () => {
    start();

    pressT();

    expect(toolbar.root.querySelector('[role="status"]')?.textContent).toBe('번역을 표시했습니다');
  });

  it('labels each block by paragraph number', () => {
    start();
    pressT();

    expect(
      blocks().map((block) => block.shadowRoot!.querySelector('button')!.getAttribute('aria-label')),
    ).toEqual(['문단 1 번역', '문단 2 번역', '문단 3 번역', '문단 4 번역']);
  });

  it('removes every block with t again or the toolbar button', () => {
    start();
    pressT();
    pressT();
    expect(blocks()).toHaveLength(0);

    toggleButton().click();
    expect(blocks()).toHaveLength(4);
    blocks()[0]!.shadowRoot!.querySelector('.sentence')!.dispatchEvent(new PointerEvent('pointerenter'));
    toggleButton().click();
    expect(blocks()).toHaveLength(0);
    expect(highlighter.shown.at(-1)).toBeNull(); // 칠해 둔 원문 문장도 지운다
  });

  it('stops showing busy when turned off while waiting', () => {
    start({ ...fixtureAnalysis, glossStatus: 'pending' });

    pressT();
    pressT();

    expect(toggleButton().hasAttribute('aria-busy')).toBe(false);
  });

  it('goes from failed through a retry to the blocks', () => {
    const { handle } = start({ ...fixtureAnalysis, glossStatus: 'failed' });
    pressT();

    handle.setAnalysis({ ...fixtureAnalysis, glossStatus: 'pending' });
    expect(notice()).toBeNull();
    expect(toggleButton().getAttribute('aria-busy')).toBe('true');
    handle.setAnalysis(ready);

    expect(blocks()).toHaveLength(4);
  });

  it('removes the notice when turned off and keeps it when the same failure repeats', () => {
    const { handle } = start({ ...fixtureAnalysis, glossStatus: 'failed' });
    pressT();
    const first = document.querySelector('yomuko-translation-notice');

    handle.setAnalysis({ ...fixtureAnalysis, glossStatus: 'failed' });
    expect(document.querySelector('yomuko-translation-notice')).toBe(first);

    pressT();
    expect(document.querySelector('yomuko-translation-notice')).toBeNull();
  });

  it('announces a ready gloss that has no translations', () => {
    start({ ...ready, gloss: { ...ready.gloss!, sentences: [{ s: 0, translationKo: '  ' }] } });

    pressT();

    expect(blocks()).toHaveLength(0);
    expect(toolbar.root.querySelector('[role="status"]')?.textContent).toBe('표시할 번역이 없습니다');
  });

  it('redraws blocks the page removed', () => {
    const { handle } = start();
    pressT();
    blocks()[0]!.remove();

    handle.setAnalysis({ ...ready });

    expect(blocks()).toHaveLength(4);
  });

  it('waits for the gloss and inserts the blocks when it arrives', () => {
    const { handle } = start({ ...fixtureAnalysis, glossStatus: 'pending' });

    pressT();
    expect(blocks()).toHaveLength(0);
    expect(toggleButton().getAttribute('aria-busy')).toBe('true');

    handle.setAnalysis(ready);

    expect(blocks()).toHaveLength(4);
    expect(toggleButton().hasAttribute('aria-busy')).toBe(false);
  });

  it('offers a retry when the gloss failed, after the title', () => {
    const { onRetry } = start({ ...fixtureAnalysis, glossStatus: 'failed' });

    pressT();

    expect(blocks()).toHaveLength(0);
    expect(document.querySelector('yomuko-translation-notice')?.previousElementSibling?.localName).toBe(
      'h1',
    );
    expect(notice()?.querySelector('.message')?.textContent).toBe('번역을 불러오지 못함');
    const retry = notice()!.querySelector('button')!;
    retry.click();
    retry.click(); // 연타해도 한 번만
    expect(onRetry).toHaveBeenCalledOnce();
    expect(retry.disabled).toBe(true);
    expect(toolbar.root.querySelector('[role="status"]')?.textContent).toBe('번역을 불러오지 못함');
  });

  it('replaces the failure notice with blocks once a retry succeeds', () => {
    const { handle } = start({ ...fixtureAnalysis, glossStatus: 'failed' });
    pressT();

    handle.setAnalysis(ready);

    expect(notice()).toBeNull();
    expect(blocks()).toHaveLength(4);
  });

  it('tells signed-out readers that translation needs an account', () => {
    start({ ...fixtureAnalysis, glossStatus: 'disabled' });

    pressT();

    expect(notice()?.querySelector('.message')?.textContent).toBe('번역은 로그인 후 볼 수 있습니다.');
    expect(notice()?.querySelector('button')).toBeNull();
  });

  it('highlights the original sentence of the hovered translation', () => {
    start();
    pressT();
    const sentence = blocks()[2]!.shadowRoot!.querySelector('.sentence')!;

    sentence.dispatchEvent(new PointerEvent('pointerenter'));
    sentence.dispatchEvent(new PointerEvent('pointerleave'));

    expect(highlighter.shown[0]?.map((range) => range.toString()).join('')).toBe(
      '本を借りる人は、スマートフォンで予約することができます。',
    );
    expect(highlighter.shown[1]).toBeNull();
  });

  it('does not redraw blocks when the same gloss arrives again', () => {
    const { handle } = start();
    pressT();
    const first = blocks()[0];

    handle.setAnalysis({ ...ready });

    expect(blocks()[0]).toBe(first);
  });

  it('keeps a paragraph expanded across updates and skips paragraphs without translations', () => {
    const { handle } = start();
    pressT();
    blocks()[1]!.shadowRoot!.querySelector('button')!.click(); // 본문 첫 문단

    handle.setAnalysis({
      ...ready,
      gloss: { ...ready.gloss!, sentences: [{ s: 1, translationKo: '새 번역' }] },
    });

    expect(blocks()).toHaveLength(1);
    expect(blocks()[0]!.previousElementSibling).toBe(document.querySelector('#js-article-body p'));
    const root = blocks()[0]!.shadowRoot!;
    expect(root.querySelector('button')!.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('.sentence')?.textContent).toBe('새 번역');
  });

  it('cleans up blocks, toggle and highlight when aborted', () => {
    start();
    pressT();

    controller.abort();
    pressT();

    expect(blocks()).toHaveLength(0);
    expect(toolbar.root.querySelector('button[data-toggle="번역"]')).toBeNull();
    expect(highlighter.destroyed).toBe(true);
  });

  it('does nothing with an already aborted signal and frees a given highlighter', () => {
    controller.abort();

    start();
    pressT();

    expect(blocks()).toHaveLength(0);
    expect(toolbar.root.querySelector('button[data-toggle="번역"]')).toBeNull();
    expect(highlighter.destroyed).toBe(true);
  });

  it('creates its own sentence highlighter only when a sentence is hovered', () => {
    startTranslation({
      doc: document,
      map,
      analysis: ready,
      signal: controller.signal,
      toolbar,
      onRetry: () => {},
      shadowMode: 'open',
    });
    expect(document.getElementById('yomuko-sentence-style')).toBeNull();

    pressT();
    blocks()[0]!.shadowRoot!.querySelector('.sentence')!.dispatchEvent(new PointerEvent('pointerenter'));

    expect(document.querySelector('yomuko-highlight, #yomuko-sentence-style')).not.toBeNull();
  });
});
