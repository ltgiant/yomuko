import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureAnalysis, renderFixture } from '../hit-test/test-helpers';
import { OVERLAY_ATTRIBUTE, type TextMap, buildTextMap } from '../text/text-map';
import { TRANSLATION_UI, createTranslationBlock, groupSentencesByBlock } from './blocks';

let map: TextMap;

beforeEach(() => {
  map = renderFixture();
});

describe('groupSentencesByBlock', () => {
  it('groups sentences by the paragraph or heading they start in', () => {
    const groups = groupSentencesByBlock(map, fixtureAnalysis.sentences);

    expect(groups.map((group) => [group.element.localName, group.sentences.map((s) => s.s)])).toEqual([
      ['h1', [0]],
      ['p', [1]],
      ['p', [2]],
      ['p', [3]],
    ]);
  });

  it('puts several sentences of one paragraph together', () => {
    document.body.innerHTML = '<div><p>一つ目。二つ目。</p><p>三つ目。</p></div>';
    const ownMap = buildTextMap([document.querySelector('div')!]);
    const sentences = [
      { s: 0, start: 0, end: 4 },
      { s: 1, start: 4, end: 8 },
      { s: 2, start: 9, end: 13 },
    ];

    const groups = groupSentencesByBlock(ownMap, sentences);

    expect(groups.map((group) => group.sentences.map((s) => s.s))).toEqual([[0, 1], [2]]);
  });

  it('keeps groups inside the article and merges repeated blocks', () => {
    document.body.innerHTML = '<div id="root">前<p>中。</p>後。</div>';
    const root = document.getElementById('root')!;
    const ownMap = buildTextMap([root]);
    const sentences = [
      { s: 0, start: 0, end: 1 },
      { s: 1, start: 2, end: 4 },
      { s: 2, start: 5, end: 7 },
    ];

    const groups = groupSentencesByBlock(ownMap, sentences);

    expect(groups.map((group) => [group.element.id || group.element.localName, group.sentences.map((s) => s.s)])).toEqual([
      ['root', [0, 2]],
      ['p', [1]],
    ]);
  });

  it('skips sentences without a DOM position', () => {
    expect(groupSentencesByBlock(map, [{ s: 9, start: 10_000, end: 10_010 }])).toEqual([]);
  });
});

describe('createTranslationBlock', () => {
  const translations = new Map([
    [1, '도쿄의 동네 도서관에서 새 서비스가 시작되었습니다.'],
  ]);

  it('is a collapsed, marked block that keeps page text out', () => {
    const block = createTranslationBlock(document, {
      sentences: [{ s: 1, start: 18, end: 43 }],
      translations,
      onHoverSentence: () => {},
      label: '문단 3 번역',
      shadowMode: 'open',
    });

    expect(block.host.localName).toBe('yomuko-translation');
    expect(block.host.getAttribute(OVERLAY_ATTRIBUTE)).toBe(TRANSLATION_UI);
    expect(block.host.style.getPropertyPriority('display')).toBe('important');
    const toggle = block.root.querySelector('button')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('문단 3 번역');
    expect(toggle.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(block.root.querySelector<HTMLElement>('.body')!.hidden).toBe(true);
  });

  it('expands and collapses on click', () => {
    const block = createTranslationBlock(document, {
      sentences: [{ s: 1, start: 18, end: 43 }],
      translations,
      onHoverSentence: () => {},
      label: '문단 1 번역',
    });
    const toggle = block.root.querySelector('button')!;

    toggle.click();
    expect(toggle.textContent?.trim().startsWith('번역')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(block.root.querySelector<HTMLElement>('.body')!.hidden).toBe(false);
    expect(block.root.querySelector('.sentence')?.textContent).toBe(translations.get(1));
    expect(block.root.querySelector('.sentence')?.getAttribute('lang')).toBe('ko');

    toggle.click();
    expect(block.root.querySelector<HTMLElement>('.body')!.hidden).toBe(true);
  });

  it('reports which sentence the pointer is on', () => {
    const onHoverSentence = vi.fn();
    const block = createTranslationBlock(document, {
      sentences: [{ s: 1, start: 18, end: 43 }],
      translations,
      onHoverSentence,
      label: '문단 1 번역',
    });
    const sentence = block.root.querySelector('.sentence')!;

    sentence.dispatchEvent(new PointerEvent('pointerenter'));
    sentence.dispatchEvent(new PointerEvent('pointerleave'));

    expect(onHoverSentence.mock.calls).toEqual([[1], [null]]);
  });

  it('skips sentences without a translation and never parses HTML', () => {
    const block = createTranslationBlock(document, {
      sentences: [
        { s: 1, start: 18, end: 43 },
        { s: 2, start: 44, end: 72 },
      ],
      translations: new Map([
        [1, '   '],
        [2, '<img src=x onerror=alert(1)>'],
      ]),
      onHoverSentence: () => {},
      label: '문단 1 번역',
    });

    const sentences = [...block.root.querySelectorAll('.sentence')];
    expect(sentences.map((s) => s.textContent)).toEqual(['<img src=x onerror=alert(1)>']);
    expect(block.root.querySelector('img')).toBeNull();
  });
});
