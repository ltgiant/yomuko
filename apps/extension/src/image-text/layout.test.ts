import { describe, expect, it } from 'vitest';
import type { OcrLine } from '../snapshot/text-layer';
import { boxesFor, buildImageText, charAt, fitImage, type ImageText } from './layout';

function boxed(text: string, x: number, y: number, size: number): OcrLine {
  const chars = [...text].map((t, k) => ({ t, x: x + k * size, y, width: size, height: size }));
  return { text, x, y, width: size * chars.length, height: size, chars };
}

const RESULT = {
  width: 1000,
  height: 500,
  lines: [
    { text: 'しんぶん', x: 100, y: 60, width: 160, height: 20 }, // 후리가나 줄
    boxed('新聞を読む', 100, 80, 40),
    boxed('毎日です', 100, 120, 40), // 같은 문단의 다음 줄
    boxed('別の話', 600, 400, 40),
  ],
};

describe('buildImageText', () => {
  it('joins wrapped lines of a paragraph and separates paragraphs with line breaks', () => {
    const text = buildImageText(RESULT);

    expect(text.text).toBe('新聞を読む毎日です\n別の話');
    expect(text.chars).toHaveLength([...'新聞を読む毎日です別の話'].length);
    expect(text.chars[0]).toEqual({ start: 0, end: 1, line: 0, box: { x: 100, y: 80, width: 40, height: 40 } });
    expect(text.chars[5]!.line).toBe(1);
    expect(text.chars[9]).toMatchObject({ start: 10, line: 2 });
  });

  it('splits a line evenly when the OCR gave no character boxes', () => {
    const text = buildImageText({ width: 100, height: 100, lines: [{ text: '日本', x: 0, y: 0, width: 80, height: 40 }] });

    expect(text.chars.map((c) => c.box)).toEqual([
      { x: 0, y: 0, width: 40, height: 40 },
      { x: 40, y: 0, width: 40, height: 40 },
    ]);
  });

  it('fills characters without a box between their neighbours', () => {
    const line: OcrLine = {
      text: 'A B',
      x: 0,
      y: 0,
      width: 300,
      height: 50,
      chars: [
        { t: 'A', x: 0, y: 0, width: 100, height: 50 },
        { t: ' ', x: 0, y: 0, width: 0, height: 0 },
        { t: 'B', x: 200, y: 0, width: 100, height: 50 },
      ],
    };

    expect(buildImageText({ width: 300, height: 50, lines: [line] }).chars[1]!.box).toEqual({
      x: 100,
      y: 0,
      width: 100,
      height: 50,
    });
  });

  it('keeps surrogate pairs as one character with two code units', () => {
    const text = buildImageText({ width: 100, height: 100, lines: [boxed('𠮟る', 0, 0, 40)] });

    expect(text.chars.map(({ start, end }) => [start, end])).toEqual([
      [0, 2],
      [2, 3],
    ]);
  });
});

describe('charAt', () => {
  const text: ImageText = buildImageText(RESULT);

  it('finds the character under a point in image pixels', () => {
    expect(charAt(text, 225, 100)).toBe(3); // 読
    expect(charAt(text, 610, 410)).toBe(9); // 別
  });

  it('accepts a point slightly outside a character', () => {
    expect(charAt(text, 102, 78)).toBe(0);
  });

  it('returns null away from any text', () => {
    expect(charAt(text, 900, 50)).toBeNull();
  });
});

describe('boxesFor', () => {
  it('merges the boxes of a range per OCR line', () => {
    const text = buildImageText(RESULT);

    // 「読む毎日」 = 3..7 은 두 줄에 걸친다
    expect(boxesFor(text, 3, 7)).toEqual([
      { x: 220, y: 80, width: 80, height: 40 },
      { x: 100, y: 120, width: 80, height: 40 },
    ]);
  });
});

describe('fitImage', () => {
  const box = { left: 10, top: 20, width: 200, height: 100 };

  it('stretches the image to the box by default', () => {
    const fit = fitImage(box, 1000, 1000, 'fill');

    expect(fit.toImage(110, 70)).toEqual({ x: 500, y: 500 });
    expect(fit.toViewport({ x: 0, y: 0, width: 500, height: 500 })).toEqual(
      DOMRect.fromRect({ x: 10, y: 20, width: 100, height: 50 }),
    );
  });

  it('letterboxes with contain and crops with cover around the center', () => {
    const contain = fitImage(box, 1000, 1000, 'contain'); // 100×100, 가로 가운데
    const cover = fitImage(box, 1000, 1000, 'cover'); // 200×200, 세로 가운데

    expect(contain.toImage(110, 70)).toEqual({ x: 500, y: 500 });
    expect(contain.toImage(20, 70)).toBeNull(); // 빈 띠
    expect(cover.toImage(110, 70)).toEqual({ x: 500, y: 500 });
  });
});
