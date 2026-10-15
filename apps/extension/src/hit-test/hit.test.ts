import { beforeEach, describe, expect, it } from 'vitest';
import type { TextMap } from '../text/text-map';
import { buildTextMap, toDomPosition } from '../text/text-map';
import { type CaretPosition, caretFromPoint, hitTest, rangeFor, rangesFor } from './hit';
import { fixtureAnalysis, rect, renderFixture, word } from './test-helpers';
import { indexTokens } from './tokens';

const index = indexTokens(fixtureAnalysis.tokens);
let map: TextMap;

beforeEach(() => {
  map = renderFixture();
});

/** 본문 오프셋 앞의 caret 위치 */
function caretBefore(offset: number, textMap: TextMap = map): CaretPosition {
  const position = toDomPosition(textMap, offset)!;
  return { node: position.node, offset: position.offset };
}

/** 지정한 글자(들)만 (0,0)-(10,10)에 그려진 것처럼 잰다 */
function measureOnly(text: string) {
  return (range: Range) =>
    range.toString() === text ? [rect(0, 0, 10, 10)] : [rect(500, 500, 10, 10)];
}

const texts = (ranges: readonly Range[]) => ranges.map((range) => range.toString());

describe('hitTest', () => {
  it('returns the word under the pointer and its ranges', () => {
    const offset = map.text.indexOf('図書館で、');

    const hit = hitTest(document, map, index, 5, 5, {
      caret: () => caretBefore(offset),
      measure: measureOnly('図'),
    });

    expect(hit?.token.surface).toBe('図書館');
    expect(texts(hit!.ranges)).toEqual(['図書館']);
  });

  it('uses the character before the caret when the pointer is on its right half', () => {
    const offset = map.text.indexOf('館で、') + 1; // caret after 館

    const hit = hitTest(document, map, index, 5, 5, {
      caret: () => caretBefore(offset),
      measure: measureOnly('館'),
    });

    expect(hit?.token.surface).toBe('図書館');
  });

  it('tolerates the gap between tall lines but not far away points', () => {
    const offset = map.text.indexOf('図書館で、');
    const options = { caret: () => caretBefore(offset), measure: measureOnly('図') };

    expect(hitTest(document, map, index, 5, 16, options)?.token.surface).toBe('図書館');
    expect(hitTest(document, map, index, 5, -6, options)?.token.surface).toBe('図書館');
    expect(hitTest(document, map, index, 5, 30, options)).toBeNull();
    expect(hitTest(document, map, index, 15, 5, options)).toBeNull(); // 줄 끝 빈 곳
  });

  it('handles the first and the last character of the text', () => {
    const first = hitTest(document, map, index, 5, 5, {
      caret: () => caretBefore(0),
      measure: measureOnly(map.text[0]!),
    });
    const end = toDomPosition(map, map.text.length, 'end')!;
    const last = hitTest(document, map, index, 5, 5, {
      caret: () => end,
      measure: measureOnly('。'),
    });

    expect(first?.token.start).toBe(0);
    expect(last).toBeNull(); // 본문 끝 caret: 뒤 글자는 없고 앞 글자는 기호
  });

  it('accepts element containers from the caret API', () => {
    const paragraph = document.querySelector('#js-article-body p')!;

    const hit = hitTest(document, map, index, 5, 5, {
      caret: () => ({ node: paragraph, offset: 0 }),
      measure: measureOnly('東'),
    });

    expect(hit?.token.surface).toBe('東京');
  });

  it('returns null when the pointer is not on the caret characters', () => {
    const offset = map.text.indexOf('図書館で、');

    expect(
      hitTest(document, map, index, 5, 5, {
        caret: () => caretBefore(offset),
        measure: measureOnly('X'),
      }),
    ).toBeNull();
  });

  it('returns null over punctuation', () => {
    const offset = map.text.indexOf('、');

    expect(
      hitTest(document, map, index, 5, 5, {
        caret: () => caretBefore(offset),
        measure: measureOnly('、'),
      }),
    ).toBeNull();
  });

  it('maps furigana under the pointer to the word it reads', () => {
    const rt = document.querySelector('#js-article-body ruby rt')!; // 東京 とうきょう
    const options = { caret: () => ({ node: rt.firstChild!, offset: 1 }) };

    expect(
      hitTest(document, map, index, 5, 5, { ...options, measure: measureOnly('とうきょう') })?.token
        .surface,
    ).toBe('東京');
    expect(hitTest(document, map, index, 5, 5, { ...options, measure: measureOnly('X') })).toBeNull();
  });

  it('uses the base right before the furigana in multi-base ruby', () => {
    document.body.innerHTML = '<p><ruby>学<rt>がく</rt>校<rt>こう</rt></ruby>と<b>店</b></p>';
    const ownMap = buildTextMap([document.querySelector('p')!]);
    const ownIndex = indexTokens([word(0, 0, '学'), word(1, 1, '校'), word(2, 2, 'と')]);
    const second = document.querySelectorAll('rt')[1]!;

    const hit = hitTest(document, ownMap, ownIndex, 5, 5, {
      caret: () => ({ node: second.firstChild!, offset: 0 }),
      measure: measureOnly('こう'),
    });

    expect(hit?.token.surface).toBe('校');
  });

  it('falls back to the ruby start when no base comes before the furigana', () => {
    document.body.innerHTML = '<p><ruby><rt>かん</rt>漢</ruby></p>';
    const ownMap = buildTextMap([document.querySelector('p')!]);
    const rt = document.querySelector('rt')!;

    const hit = hitTest(document, ownMap, indexTokens([word(0, 0, '漢')]), 5, 5, {
      caret: () => ({ node: rt.firstChild!, offset: 0 }),
      measure: measureOnly('かん'),
    });

    expect(hit?.token.surface).toBe('漢');
  });

  it('ignores furigana outside the article', () => {
    const buttonRt = document.querySelector('.js-toggle-ruby rt')!;

    expect(
      hitTest(document, map, index, 5, 5, {
        caret: () => ({ node: buttonRt.firstChild!, offset: 0 }),
        measure: measureOnly(buttonRt.textContent!),
      }),
    ).toBeNull();
  });

  it('returns null outside the article or without a caret', () => {
    const date = document.querySelector('.article-date')!;

    expect(
      hitTest(document, map, index, 5, 5, {
        caret: () => ({ node: date.firstChild!, offset: 0 }),
        measure: measureOnly('2'),
      }),
    ).toBeNull();
    expect(hitTest(document, map, index, 5, 5, { caret: () => null })).toBeNull();
  });

  it('measures with the real layout by default', () => {
    const offset = map.text.indexOf('図書館で、');

    // happy-dom에는 레이아웃이 없어 글자 사각형이 비어 있다. 실제 측정은 3.4a 브라우저 점검에서 본다
    expect(hitTest(document, map, index, 5, 5, { caret: () => caretBefore(offset) })).toBeNull();
  });
});

describe('rangesFor', () => {
  it('splits a word at inline elements and leaves furigana out', () => {
    document.body.innerHTML = '<p><ruby>学<rt>がく</rt></ruby><ruby>校<rt>こう</rt></ruby>へ</p>';
    const ownMap = buildTextMap([document.querySelector('p')!]);

    expect(texts(rangesFor(document, ownMap, 0, 2))).toEqual(['学', '校']);
  });

  it('cuts partial segments at the word edges', () => {
    const start = map.text.indexOf('山田花子さん');

    expect(texts(rangesFor(document, map, start + 2, start + 6))).toEqual(['花子', 'さん']);
  });

  it('returns nothing for stale maps', () => {
    const start = map.text.indexOf('図書館で、');
    toDomPosition(map, start)!.node.data = '変';

    expect(rangesFor(document, map, start, start + 3)).toEqual([]);
  });
});

describe('rangeFor', () => {
  it('returns null for offsets without DOM positions', () => {
    const lineBreak = map.text.indexOf('\n');

    expect(rangeFor(document, map, lineBreak, lineBreak + 1)).toBeNull();
  });
});

describe('caretFromPoint', () => {
  const node = document.createTextNode('本');

  it('prefers caretPositionFromPoint', () => {
    const doc = {
      caretPositionFromPoint: () => ({ offsetNode: node, offset: 1 }),
      caretRangeFromPoint: () => {
        throw new Error('should not be used');
      },
    } as unknown as Document;

    expect(caretFromPoint(doc, 1, 2)).toEqual({ node, offset: 1 });
  });

  it('falls back to caretRangeFromPoint (Safari)', () => {
    const doc = {
      caretRangeFromPoint: () => ({ startContainer: node, startOffset: 0 }),
    } as unknown as Document;

    expect(caretFromPoint(doc, 1, 2)).toEqual({ node, offset: 0 });
  });

  it('returns null when nothing is under the point or no API exists', () => {
    expect(
      caretFromPoint({ caretPositionFromPoint: () => null } as unknown as Document, 1, 2),
    ).toBeNull();
    expect(
      caretFromPoint({ caretRangeFromPoint: () => null } as unknown as Document, 1, 2),
    ).toBeNull();
    expect(caretFromPoint({} as Document, 1, 2)).toBeNull();
  });
});
