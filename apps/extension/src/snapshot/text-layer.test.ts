import { describe, expect, it } from 'vitest';
import { dropFurigana, fitLines, renderSnapshot, type SnapshotPayload } from './text-layer';

const PAYLOAD: SnapshotPayload = {
  imageUrl: 'yomuko://app/__snapshot/1.png',
  width: 1000,
  height: 2000,
  lines: [
    { text: '政治のニュースです。', x: 100, y: 200, width: 600, height: 50 },
    { text: '大臣になってから', x: 100, y: 300, width: 400, height: 40 },
  ],
};

describe('renderSnapshot', () => {
  it('lays the image and one transparent line per OCR line on a stage scaled to the width', () => {
    const root = document.createElement('main');

    const { stage, lines } = renderSnapshot(document, root, PAYLOAD, { viewportWidth: 500 });

    expect(stage.style.width).toBe('500px');
    expect(stage.style.height).toBe('1000px');
    expect(stage.querySelector('img')?.getAttribute('src')).toBe(PAYLOAD.imageUrl);
    expect(lines.map((line) => line.textContent)).toEqual(['政治のニュースです。', '大臣になってから']);
    expect(lines[0]!.style.left).toBe('50px');
    expect(lines[0]!.style.top).toBe('100px');
    expect(lines[0]!.style.height).toBe('25px');
    expect(lines[0]!.lang).toBe('ja');
    expect(root.firstChild).toBe(stage);
  });

  it('replaces the previous snapshot', () => {
    const root = document.createElement('main');
    renderSnapshot(document, root, PAYLOAD, { viewportWidth: 500 });

    renderSnapshot(document, root, { ...PAYLOAD, lines: [] }, { viewportWidth: 500 });

    expect(root.querySelectorAll('.stage')).toHaveLength(1);
    expect(root.querySelectorAll('.line')).toHaveLength(0);
  });
});

describe('dropFurigana', () => {
  it('drops small kana lines sitting right above a larger line they overlap', () => {
    const lines = [
      { text: 'せいじ', x: 42, y: 1608, width: 103, height: 31 },
      { text: '政治のニュースです。', x: 42, y: 1643, width: 517, height: 65 },
      { text: 'だいじん', x: 521, y: 1833, width: 114, height: 31 },
      { text: '築農林水産大臣が、大臣をやめました。', x: 42, y: 1860, width: 1073, height: 65 },
    ];

    expect(dropFurigana(lines).map((line) => line.text)).toEqual([
      '政治のニュースです。',
      '築農林水産大臣が、大臣をやめました。',
    ]);
  });

  it('keeps small lines that are not furigana', () => {
    const lines = [
      { text: '2026年10月15日', x: 38, y: 1490, width: 476, height: 42 }, // 가나가 아니다
      { text: 'ことば', x: 900, y: 1600, width: 80, height: 30 }, // 아래 줄과 겹치지 않는다
      { text: '政治のニュースです。', x: 42, y: 1643, width: 517, height: 65 },
      { text: 'おしらせ', x: 42, y: 1200, width: 120, height: 30 }, // 너무 멀다
    ];

    expect(dropFurigana(lines)).toEqual(lines);
  });
});

describe('fitLines', () => {
  it('stretches each line horizontally so its text covers the OCR box', () => {
    const root = document.createElement('main');
    const { lines } = renderSnapshot(document, root, PAYLOAD, { viewportWidth: 500 });

    fitLines(lines, (line) => (line.textContent === '大臣になってから' ? 100 : 300));

    expect(lines[0]!.style.transform).toBe('scaleX(1)');
    expect(lines[1]!.style.transform).toBe('scaleX(2)');
  });

  it('leaves lines it cannot measure alone', () => {
    const root = document.createElement('main');
    const { lines } = renderSnapshot(document, root, PAYLOAD, { viewportWidth: 500 });

    fitLines(lines, () => 0);

    expect(lines[0]!.style.transform).toBe('');
  });
});
