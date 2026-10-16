import { describe, expect, it } from 'vitest';
import {
  type OcrLine,
  type SnapshotPayload,
  dropFurigana,
  fitLines,
  groupParagraphs,
  renderSnapshot,
} from './text-layer';

const PAYLOAD: SnapshotPayload = {
  imageUrl: 'yomuko://app/__snapshot/1.png',
  width: 1000,
  height: 2000,
  lines: [
    { text: '政治のニュースです。', x: 100, y: 200, width: 600, height: 50 },
    { text: '大臣になってから', x: 100, y: 400, width: 400, height: 40 },
  ],
};

const line = (text: string, x: number, y: number, width: number, height: number): OcrLine => ({
  text,
  x,
  y,
  width,
  height,
});

describe('renderSnapshot', () => {
  it('lays the image and transparent lines grouped into paragraphs on a stage scaled to the width', () => {
    const root = document.createElement('main');

    const { stage, paragraphs, lines } = renderSnapshot(document, root, PAYLOAD, {
      viewportWidth: 500,
    });

    expect(stage.style.width).toBe('500px');
    expect(stage.style.height).toBe('1000px');
    expect(stage.querySelector('img')?.getAttribute('src')).toBe(PAYLOAD.imageUrl);
    expect(paragraphs.map((p) => p.textContent)).toEqual(['政治のニュースです。', '大臣になってから']);
    expect(lines[0]!.localName).toBe('span');
    expect(lines[0]!.style.left).toBe('50px');
    expect(lines[0]!.style.top).toBe('100px');
    expect(lines[0]!.style.height).toBe('25px');
    expect(paragraphs[0]!.lang).toBe('ja');
    expect(root.firstChild).toBe(stage);
  });

  it('writes tall narrow lines vertically', () => {
    const root = document.createElement('main');

    const { lines } = renderSnapshot(
      document,
      root,
      { ...PAYLOAD, lines: [line('縦書きの文', 800, 100, 50, 400)] },
      { viewportWidth: 1000 },
    );

    expect(lines[0]!.classList.contains('vertical')).toBe(true);
    expect(lines[0]!.style.fontSize).toBe('42.5px');
  });

  it('replaces the previous snapshot', () => {
    const root = document.createElement('main');
    renderSnapshot(document, root, PAYLOAD, { viewportWidth: 500 });

    renderSnapshot(document, root, { ...PAYLOAD, lines: [] }, { viewportWidth: 500 });

    expect(root.querySelectorAll('.stage')).toHaveLength(1);
    expect(root.querySelectorAll('.line')).toHaveLength(0);
  });
});

describe('renderSnapshot with character boxes', () => {
  const withChars: OcrLine = {
    ...line('2027年3月', 100, 200, 300, 50),
    chars: [
      { t: '2', x: 100, y: 200, width: 25, height: 50 },
      { t: '0', x: 125, y: 200, width: 25, height: 50 },
      { t: '2', x: 150, y: 200, width: 25, height: 50 },
      { t: '7', x: 175, y: 200, width: 25, height: 50 },
      { t: '年', x: 200, y: 200, width: 50, height: 50 },
      { t: '3', x: 250, y: 200, width: 25, height: 50 },
      { t: '月', x: 275, y: 200, width: 50, height: 50 },
    ],
  };

  it('places each character on its own OCR box', () => {
    const root = document.createElement('main');

    const { lines, pieces, paragraphs } = renderSnapshot(
      document,
      root,
      { ...PAYLOAD, lines: [withChars] },
      { viewportWidth: 500 },
    );

    expect(lines).toHaveLength(1);
    expect(paragraphs[0]!.textContent).toBe('2027年3月');
    expect(pieces.map((p) => p.textContent)).toEqual(['2', '0', '2', '7', '年', '3', '月']);
    const kanji = pieces[4]!;
    expect([kanji.style.left, kanji.style.top, kanji.style.height]).toEqual(['100px', '100px', '25px']);
    expect(kanji.dataset.extent).toBe('25');
  });

  it('places characters without a box right after the previous one', () => {
    const root = document.createElement('main');
    const spaced: OcrLine = {
      ...line('A B', 0, 0, 300, 50),
      chars: [
        { t: 'A', x: 0, y: 0, width: 100, height: 50 },
        { t: ' ', x: 0, y: 0, width: 0, height: 0 },
        { t: 'B', x: 200, y: 0, width: 100, height: 50 },
      ],
    };

    const { pieces } = renderSnapshot(document, root, { ...PAYLOAD, lines: [spaced] }, { viewportWidth: 1000 });

    expect(pieces[1]!.style.left).toBe('100px');
    expect(pieces[1]!.dataset.extent).toBe('100');
  });

  it('falls back to the whole line when the boxes do not spell the text', () => {
    const root = document.createElement('main');

    const { pieces } = renderSnapshot(
      document,
      root,
      { ...PAYLOAD, lines: [{ ...withChars, chars: withChars.chars!.slice(1) }] },
      { viewportWidth: 500 },
    );

    expect(pieces.map((p) => p.textContent)).toEqual(['2027年3月']);
  });
});

describe('groupParagraphs', () => {
  it('joins lines that wrap within one paragraph, in reading order', () => {
    const wrapped = [
      line('大臣になってか', 40, 120, 700, 60),
      line('築農林水産大臣が、', 40, 40, 900, 60),
      line('ら1か月です。', 40, 200, 500, 60),
      line('次の話です。', 40, 400, 500, 60), // 줄 간격이 넓다
      line('右の列', 900, 400, 200, 60), // 왼쪽 끝이 다르다
      line('小さい字', 40, 470, 300, 30), // 크기가 다르다
    ];

    expect(groupParagraphs(wrapped).map((p) => p.map((l) => l.text).join(''))).toEqual([
      '築農林水産大臣が、大臣になってから1か月です。',
      '次の話です。',
      '右の列',
      '小さい字',
    ]);
  });

  it('orders vertical columns from right to left', () => {
    const columns = [line('左の列', 140, 0, 50, 300), line('右の列', 200, 0, 50, 300)];

    expect(groupParagraphs(columns).map((p) => p.map((l) => l.text).join(''))).toEqual([
      '右の列左の列',
    ]);
  });
});

describe('dropFurigana', () => {
  it('drops small kana lines sitting right above a larger line they overlap', () => {
    const lines = [
      line('せいじ', 42, 1608, 103, 31),
      line('政治のニュースです。', 42, 1643, 517, 65),
      line('だいじん', 521, 1833, 114, 31),
      line('築農林水産大臣が、大臣をやめました。', 42, 1860, 1073, 65),
    ];

    expect(dropFurigana(lines).map((l) => l.text)).toEqual([
      '政治のニュースです。',
      '築農林水産大臣が、大臣をやめました。',
    ]);
  });

  it('keeps small lines that are not furigana, and vertical lines', () => {
    const lines = [
      line('2026年10月15日', 38, 1490, 476, 42), // 가나가 아니다
      line('ことば', 900, 1600, 80, 30), // 아래 줄과 겹치지 않는다
      line('政治のニュースです。', 42, 1643, 517, 65),
      line('おしらせ', 42, 1200, 120, 30), // 너무 멀다
      line('たてがき', 42, 1500, 30, 120), // 세로 줄
    ];

    expect(dropFurigana(lines)).toEqual(lines);
  });
});

describe('fitLines', () => {
  it('stretches each line along its writing direction so its text covers the OCR box', () => {
    const root = document.createElement('main');
    const { lines } = renderSnapshot(
      document,
      root,
      { ...PAYLOAD, lines: [...PAYLOAD.lines, line('縦書', 900, 100, 50, 400)] },
      { viewportWidth: 500 },
    );

    fitLines(lines, (el) => (el.textContent === '大臣になってから' ? 100 : el.textContent === '縦書' ? 50 : 300));

    expect(lines[0]!.style.transform).toBe('scaleX(1)');
    expect(lines[1]!.style.transform).toBe('scaleX(2)');
    expect(lines[2]!.style.transform).toBe('scaleY(4)');
  });

  it('leaves lines it cannot measure alone', () => {
    const root = document.createElement('main');
    const { lines } = renderSnapshot(document, root, PAYLOAD, { viewportWidth: 500 });

    fitLines(lines, () => 0);

    expect(lines[0]!.style.transform).toBe('');
  });
});
