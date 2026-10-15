import type { Token } from '@yomuko/contracts';
import { type TextMap, toDomPosition, toTextOffset } from '../text/text-map';
import { type TokenIndex, tokenAt } from './tokens';

export interface CaretPosition {
  readonly node: Node;
  readonly offset: number;
}

export interface Hit {
  readonly token: Token;
  /** 토큰의 텍스트 조각별 범위. 후리가나(rt)는 들어가지 않는다 (하이라이트·팝업 위치용) */
  readonly ranges: readonly Range[];
}

export type Measure = (range: Range) => readonly DOMRectReadOnly[];

export const measureClientRects: Measure = (range) => [...range.getClientRects()];

export interface HitTestOptions {
  caret?: (doc: Document, x: number, y: number) => CaretPosition | null;
  measure?: Measure;
}

interface CaretDocument {
  caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?(x: number, y: number): Range | null;
}

// 글자 사각형은 글리프 높이뿐이라 줄 간격이 넓으면 위아래에 빈틈이 생긴다. caret이 이미 가장
// 가까운 줄을 골랐으므로 세로로는 글자 높이의 이만큼까지 너그럽게 본다(가로는 그대로 엄격히)
const LINE_SLACK = 0.75;

/**
 * 화면 좌표의 caret 위치. 표준 caretPositionFromPoint를 먼저 쓰고, 없으면(Safari 등)
 * caretRangeFromPoint로 대신한다.
 */
export function caretFromPoint(doc: Document, x: number, y: number): CaretPosition | null {
  const caretDoc = doc as unknown as CaretDocument;
  if (typeof caretDoc.caretPositionFromPoint === 'function') {
    const position = caretDoc.caretPositionFromPoint(x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }
  if (typeof caretDoc.caretRangeFromPoint === 'function') {
    const range = caretDoc.caretRangeFromPoint(x, y);
    return range ? { node: range.startContainer, offset: range.startOffset } : null;
  }
  return null;
}

/** 본문 범위 [start, end)의 DOM Range. DOM 위치가 없는 오프셋(넣은 줄바꿈 등)이면 null */
export function rangeFor(doc: Document, map: TextMap, start: number, end: number): Range | null {
  const from = toDomPosition(map, start, 'start');
  const to = toDomPosition(map, end, 'end');
  if (from === null || to === null) return null;
  const range = doc.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  return range;
}

/**
 * 본문 범위 [start, end)를 텍스트 조각마다 나눈 Range들. 조각 사이의 후리가나는 들어가지 않는다.
 * 맵이 낡았으면 빈 배열.
 */
export function rangesFor(doc: Document, map: TextMap, start: number, end: number): Range[] {
  const ranges: Range[] = [];
  for (const segment of map.segments) {
    if (segment.end <= start) continue;
    if (segment.start >= end) break;
    const range = rangeFor(doc, map, Math.max(start, segment.start), Math.min(end, segment.end));
    if (range === null) return [];
    ranges.push(range);
  }
  return ranges;
}

function contains(rect: DOMRectReadOnly, x: number, y: number): boolean {
  const slack = rect.height * LINE_SLACK;
  return x >= rect.left && x <= rect.right && y >= rect.top - slack && y <= rect.bottom + slack;
}

/** caret이 후리가나(rt) 안이면 그 rt와, 읽기가 붙은 바로 앞 base 글자의 오프셋 */
function furiganaBase(map: TextMap, node: Node): { rt: Element; offset: number } | null {
  const element = node instanceof Element ? node : node.parentElement;
  const rt = element?.closest('rt');
  if (!rt) return null;
  for (let sibling = rt.previousSibling; sibling !== null; sibling = sibling.previousSibling) {
    if (sibling instanceof Element && sibling.localName === 'rt') break; // 앞 base의 읽기
    const offset = toTextOffset(map, sibling, 0);
    if (offset !== null) return { rt, offset };
  }
  const ruby = rt.closest('ruby');
  const offset = ruby ? toTextOffset(map, ruby, 0) : null;
  return offset === null ? null : { rt, offset };
}

/**
 * 좌표 아래의 단어(F2 hit-test, task 3.4). caret은 글자 사이를 가리키므로 caret 뒤 글자와 앞 글자
 * 중 실제로 좌표를 덮는 글자를 고른다(줄 끝 빈 곳에서 마지막 단어가 잡히지 않게).
 */
export function hitTest(
  doc: Document,
  map: TextMap,
  index: TokenIndex,
  x: number,
  y: number,
  { caret = caretFromPoint, measure = measureClientRects }: HitTestOptions = {},
): Hit | null {
  const position = caret(doc, x, y);
  if (position === null) return null;
  const covers = (range: Range) => measure(range).some((rect) => contains(rect, x, y));
  const toHit = (offset: number): Hit | null => {
    const token = tokenAt(index, offset);
    const ranges = token ? rangesFor(doc, map, token.start, token.end) : [];
    return token && ranges.length > 0 ? { token, ranges } : null;
  };

  const furigana = furiganaBase(map, position.node);
  if (furigana !== null) {
    const range = doc.createRange();
    range.selectNodeContents(furigana.rt);
    return covers(range) ? toHit(furigana.offset) : null;
  }

  const offset = toTextOffset(map, position.node, position.offset);
  if (offset === null) return null;
  for (const candidate of [offset, offset - 1]) {
    const range = rangeFor(doc, map, candidate, candidate + 1);
    if (range !== null && covers(range)) return toHit(candidate);
  }
  return null;
}
