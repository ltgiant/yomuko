import { afterEach, describe, expect, it, vi } from 'vitest';
import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { HIGHLIGHT_NAME, createHighlighter, supportsCustomHighlight } from './highlight';
import { rect } from './test-helpers';

function sampleRanges(): Range[] {
  document.body.innerHTML = '<p>図書館で</p>';
  const text = document.querySelector('p')!.firstChild!;
  return [0, 2].map((start) => {
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, start + 1);
    return range;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.querySelector('yomuko-highlight')?.remove();
});

/** Highlight는 Range의 집합(setlike)이다 */
class FakeHighlight extends Set<Range> {}

function stubHighlightApi() {
  const registry = new Map<string, FakeHighlight>();
  const set = vi.spyOn(registry, 'set');
  const remove = vi.spyOn(registry, 'delete');
  vi.stubGlobal('Highlight', FakeHighlight);
  vi.stubGlobal('CSS', { highlights: registry });
  return { registry, set, remove };
}

describe('supportsCustomHighlight', () => {
  it('needs both the Highlight constructor and the registry', () => {
    expect(supportsCustomHighlight({ Highlight: class {}, CSS: { highlights: new Map() } })).toBe(
      true,
    );
    expect(supportsCustomHighlight({ CSS: { highlights: new Map() } })).toBe(false);
    expect(supportsCustomHighlight({ Highlight: class {} })).toBe(false);
  });
});

describe('createHighlighter with the CSS Custom Highlight API', () => {
  it('registers one highlight once and changes only its ranges (Safari repaints only then)', () => {
    const { registry, set, remove } = stubHighlightApi();
    const [first, second] = sampleRanges() as [Range, Range];

    const highlighter = createHighlighter(document);
    const highlight = registry.get(HIGHLIGHT_NAME)!;
    highlighter.show([first]);
    highlighter.show([second]);

    expect(highlighter.kind).toBe('custom-highlight');
    expect([...highlight]).toEqual([second]);
    expect(set).toHaveBeenCalledOnce(); // 다시 등록하거나 지우지 않는다
    expect(remove).not.toHaveBeenCalled();
    expect(document.querySelector(`style[${OVERLAY_ATTRIBUTE}]`)?.textContent).toContain(
      `::highlight(${HIGHLIGHT_NAME})`,
    );

    highlighter.show(null);
    expect(highlight.size).toBe(0);
    expect(registry.get(HIGHLIGHT_NAME)).toBe(highlight);

    highlighter.show([first]);
    highlighter.destroy();
    expect(highlight.size).toBe(0); // 지우기 전에 비워 칠한 자리를 다시 그리게 한다
    expect(registry.has(HIGHLIGHT_NAME)).toBe(false);
    expect(document.querySelector(`style[${OVERLAY_ATTRIBUTE}]`)).toBeNull();
  });

  it('draws ruby text with overlay boxes because WebKit does not paint highlights there', () => {
    const { registry } = stubHighlightApi();
    document.body.innerHTML = '<p><ruby>大臣<rt>だいじん</rt></ruby>を<ruby>辞<rt>や</rt></ruby>めた</p>';
    const [first, second] = [...document.querySelectorAll('ruby')] as unknown as [Element, Element];
    const kanji = document.createRange();
    kanji.selectNodeContents(first.firstChild!);
    const kana = document.createRange();
    kana.setStart(first.nextSibling!, 0);
    kana.setEnd(first.nextSibling!, 1);
    const across = document.createRange(); // ruby 요소 앞에서 시작해 본문 안에서 끝난다
    across.setStartBefore(second);
    across.setEnd(second.firstChild!, 1);
    const measure = vi.fn((range: Range) => [rect(range === kanji ? 0 : 50, 0, 40, 20)]);

    const highlighter = createHighlighter(document, { measure });
    highlighter.show([kanji, kana, across]);

    expect(highlighter.kind).toBe('mixed');
    expect([...registry.get(HIGHLIGHT_NAME)!]).toEqual([kana]);
    expect(measure.mock.calls.map(([range]) => range)).toEqual([kanji, across]);
    expect(document.querySelectorAll('yomuko-highlight yomuko-box')).toHaveLength(2);

    highlighter.show([kana]);
    expect(document.querySelectorAll('yomuko-highlight yomuko-box')).toHaveLength(0);
    expect(highlighter.kind).toBe('custom-highlight');

    highlighter.destroy();
    expect(document.querySelector('yomuko-highlight')).toBeNull();
    expect(registry.has(HIGHLIGHT_NAME)).toBe(false);
  });

  it('adds no overlay container until a ruby range shows up', () => {
    stubHighlightApi();

    const highlighter = createHighlighter(document);
    highlighter.show(sampleRanges());

    expect(document.querySelector('yomuko-highlight')).toBeNull();
    highlighter.destroy();
  });

  it('keeps differently named highlights apart', () => {
    const { registry } = stubHighlightApi();
    const ranges = sampleRanges();

    const word = createHighlighter(document);
    const sentence = createHighlighter(document, { name: 'yomuko-sentence', color: 'blue' });
    word.show(ranges);
    sentence.show(ranges);
    sentence.destroy();

    expect([...registry.keys()]).toEqual([HIGHLIGHT_NAME]);
    expect(document.querySelectorAll(`style[${OVERLAY_ATTRIBUTE}]`)).toHaveLength(1);
    word.destroy();
  });

  it('falls back to overlay boxes when the page blocks our stylesheet', () => {
    stubHighlightApi();
    vi.spyOn(HTMLStyleElement.prototype, 'sheet', 'get').mockReturnValue(null);

    const highlighter = createHighlighter(document);

    expect(highlighter.kind).toBe('overlay');
    expect(document.querySelector(`style[${OVERLAY_ATTRIBUTE}]`)).toBeNull();
    highlighter.destroy();
  });
});

describe('createHighlighter with overlay boxes', () => {
  it('draws one box per line rect relative to its own container', () => {
    const ranges = sampleRanges();
    const highlighter = createHighlighter(document, {
      customHighlight: false,
      measure: (range) =>
        range === ranges[0] ? [rect(1, 2, 30, 16), rect(1, 20, 12, 16)] : [rect(50, 2, 10, 16)],
    });
    // 컨테이너가 페이지 원점에서 (-10, -100)에 있다 (스크롤했거나 body에 margin이 있다)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(-10, -100, 0, 0));

    highlighter.show(ranges);

    expect(highlighter.kind).toBe('overlay');
    const container = document.querySelector(`yomuko-highlight[${OVERLAY_ATTRIBUTE}]`)!;
    expect(container.parentElement).toBe(document.documentElement);
    const boxes = [...container.children] as HTMLElement[];
    expect(boxes.map((box) => [box.localName, box.style.left, box.style.top, box.style.width])).toEqual([
      ['yomuko-box', '11px', '102px', '30px'],
      ['yomuko-box', '11px', '120px', '12px'],
      ['yomuko-box', '60px', '102px', '10px'],
    ]);

    highlighter.show(null);
    expect(container.children).toHaveLength(0);

    highlighter.destroy();
    expect(document.querySelector('yomuko-highlight')).toBeNull();
  });

  it('lets the pointer through its boxes so hover still finds the word underneath', () => {
    const ranges = sampleRanges();
    const highlighter = createHighlighter(document, {
      customHighlight: false,
      measure: () => [rect(0, 0, 20, 16)],
    });

    highlighter.show(ranges);

    // all:initial은 컨테이너의 pointer-events:none을 물려받지 않는다. 박스가 포인터를 받으면
    // 다음 pointermove가 우리 UI 위로 잡혀 단어가 지워진다 (NHK 루비 단어 팝업이 바로 닫힘)
    const boxes = [...document.querySelectorAll('yomuko-box')] as HTMLElement[];
    expect(boxes).toHaveLength(2);
    expect(boxes.map((box) => box.style.pointerEvents)).toEqual(['none', 'none']);
    highlighter.destroy();
  });

  it('measures with the real layout by default', () => {
    const ranges = sampleRanges();
    const highlighter = createHighlighter(document, { customHighlight: false });

    highlighter.show(ranges);

    // happy-dom에는 레이아웃이 없다. 실제 그리기는 3.4a 브라우저 점검에서 본다
    expect(document.querySelector('yomuko-highlight')?.childElementCount).toBe(0);
    highlighter.destroy();
  });
});
