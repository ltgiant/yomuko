import type { OcrResult } from '../snapshot/payload';
import { dropFurigana, groupParagraphs, isVertical, type OcrLine } from '../snapshot/text-layer';

/**
 * 웹페이지 이미지의 OCR 결과를 글로 만들고, 글자 위치와 화면 좌표를 오간다 (이미지 속 글자 읽기).
 * 좌표는 OCR한 이미지의 픽셀(왼쪽 위 기준)이고, 화면에 그려진 크기·object-fit에 맞춰 바꾼다.
 */

export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ImageChar {
  /** 글에서의 위치 [start, end) (UTF-16) */
  readonly start: number;
  readonly end: number;
  /** OCR 줄 번호 (하이라이트를 줄마다 묶는다) */
  readonly line: number;
  readonly box: PixelBox;
}

export interface ImageText {
  readonly width: number;
  readonly height: number;
  /** 문단 안 줄은 이어 붙이고 문단 사이는 줄바꿈 */
  readonly text: string;
  readonly chars: readonly ImageChar[];
}

/** 줄의 글자와 상자. 상자가 없으면 줄을 고르게 나누고, 빠진 상자(공백)는 이웃 사이를 채운다 */
function charBoxes(line: OcrLine): { t: string; box: PixelBox }[] {
  const vertical = isVertical(line);
  const spelled = line.chars?.map((c) => c.t).join('') === line.text ? line.chars! : null;
  if (spelled === null) {
    const chars = [...line.text];
    const step = (vertical ? line.height : line.width) / Math.max(1, chars.length);
    return chars.map((t, k) => ({
      t,
      box: vertical
        ? { x: line.x, y: line.y + k * step, width: line.width, height: step }
        : { x: line.x + k * step, y: line.y, width: step, height: line.height },
    }));
  }
  const lineEnd = vertical ? line.y + line.height : line.x + line.width;
  let cursor = vertical ? line.y : line.x;
  return spelled.map((char, k) => {
    if (char.width > 0 && char.height > 0) {
      cursor = vertical ? char.y + char.height : char.x + char.width;
      return { t: char.t, box: { x: char.x, y: char.y, width: char.width, height: char.height } };
    }
    const next = spelled.slice(k + 1).find((c) => c.width > 0 && c.height > 0);
    const start = cursor;
    const end = next ? (vertical ? next.y : next.x) : lineEnd;
    cursor = end;
    const extent = Math.max(0, end - start);
    return {
      t: char.t,
      box: vertical
        ? { x: line.x, y: start, width: line.width, height: extent }
        : { x: start, y: line.y, width: extent, height: line.height },
    };
  });
}

export function buildImageText(result: OcrResult): ImageText {
  let text = '';
  const chars: ImageChar[] = [];
  let lineNumber = 0;
  groupParagraphs(dropFurigana(result.lines)).forEach((paragraph, k) => {
    if (k > 0) text += '\n';
    for (const line of paragraph) {
      for (const { t, box } of charBoxes(line)) {
        const start = text.length;
        text += t;
        chars.push({ start, end: text.length, line: lineNumber, box });
      }
      lineNumber += 1;
    }
  });
  return { width: result.width, height: result.height, text, chars };
}

/** 이미지 픽셀 좌표의 글자 번호. 글자 상자를 두께의 20%만큼 넓혀 가장 가까운 것, 없으면 null */
export function charAt(text: ImageText, x: number, y: number): number | null {
  let best: number | null = null;
  let bestDistance = Infinity;
  text.chars.forEach(({ box }, k) => {
    const slack = Math.min(box.width, box.height) * 0.2;
    if (
      x < box.x - slack ||
      x > box.x + box.width + slack ||
      y < box.y - slack ||
      y > box.y + box.height + slack
    ) {
      return;
    }
    const distance = Math.hypot(x - (box.x + box.width / 2), y - (box.y + box.height / 2));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = k;
    }
  });
  return best;
}

/** 글 범위 [start, end)의 상자들 (OCR 줄마다 하나로 합친다) */
export function boxesFor(text: ImageText, start: number, end: number): PixelBox[] {
  const lines = new Map<number, { left: number; top: number; right: number; bottom: number }>();
  for (const char of text.chars) {
    if (char.start < start || char.end > end) continue;
    const { x, y, width, height } = char.box;
    const current = lines.get(char.line);
    lines.set(
      char.line,
      current
        ? {
            left: Math.min(current.left, x),
            top: Math.min(current.top, y),
            right: Math.max(current.right, x + width),
            bottom: Math.max(current.bottom, y + height),
          }
        : { left: x, top: y, right: x + width, bottom: y + height },
    );
  }
  return [...lines.values()].map((b) => ({
    x: b.left,
    y: b.top,
    width: b.right - b.left,
    height: b.bottom - b.top,
  }));
}

export interface ContentBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ImageFit {
  /** 화면 좌표 → 이미지 픽셀 (그림이 그려지지 않은 빈 띠면 null) */
  toImage(x: number, y: number): { x: number; y: number } | null;
  toViewport(box: PixelBox): DOMRectReadOnly;
}

/**
 * 이미지가 내용 상자(content box)에 어떻게 그려졌는지. object-fit은 fill·contain·cover·none·
 * scale-down을 다루고 object-position은 가운데로 본다
 */
export function fitImage(content: ContentBox, width: number, height: number, objectFit: string): ImageFit {
  let scaleX = content.width / width;
  let scaleY = content.height / height;
  if (objectFit !== 'fill') {
    const contain = Math.min(scaleX, scaleY);
    const scale =
      objectFit === 'cover'
        ? Math.max(scaleX, scaleY)
        : objectFit === 'none'
          ? 1
          : objectFit === 'scale-down'
            ? Math.min(1, contain)
            : contain;
    scaleX = scale;
    scaleY = scale;
  }
  const left = content.left + (content.width - width * scaleX) / 2;
  const top = content.top + (content.height - height * scaleY) / 2;
  return {
    toImage(x, y) {
      const inside =
        x >= Math.max(left, content.left) &&
        x <= Math.min(left + width * scaleX, content.left + content.width) &&
        y >= Math.max(top, content.top) &&
        y <= Math.min(top + height * scaleY, content.top + content.height);
      return inside ? { x: (x - left) / scaleX, y: (y - top) / scaleY } : null;
    },
    toViewport(box) {
      return DOMRect.fromRect({
        x: left + box.x * scaleX,
        y: top + box.y * scaleY,
        width: box.width * scaleX,
        height: box.height * scaleY,
      });
    },
  };
}
