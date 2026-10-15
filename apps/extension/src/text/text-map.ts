/**
 * 본문 텍스트·오프셋 맵 (docs/system_design.md §2).
 *
 * 기사 블록의 텍스트 노드를 문서 순서대로 이어 붙여 워커에 보낼 본문을 만들고, 본문 오프셋
 * (UTF-16 코드 유닛, JS 문자열 인덱스)과 (텍스트 노드, 노드 안 오프셋)을 서로 바꾼다.
 * 본문 해시가 분석 캐시 키이므로 아래 규칙을 바꾸면 기존 분석이 모두 새로 만들어진다.
 *
 * - 후리가나(rt·rp·rtc), 스크립트·스타일, 폼 컨트롤, 삽입 콘텐츠(video·iframe·svg 등), hidden이나
 *   인라인 display:none 요소, 우리 오버레이 요소는 뺀다.
 * - 블록 경계와 br은 줄바꿈 하나로 바꾼다(빈 줄·맨 앞뒤 줄바꿈은 만들지 않는다).
 * - CSS white-space: normal처럼 줄 안의 ASCII 공백 연속은 공백 한 칸으로 접고, 줄 앞뒤 공백은
 *   자른다(pre 안은 그대로). 접은 공백은 원래 공백 문자 하나에 대응한다.
 * - 짝 없는 서로게이트는 U+FFFD로 바꾼다(워커가 거부한다). 길이는 그대로다.
 *
 * 맵은 만든 순간의 DOM을 가리킨다. 페이지가 본문 텍스트 노드를 바꾸면 해당 위치 변환은 null을
 * 돌려주므로(isTextMapCurrent로도 확인) 호출하는 쪽이 맵을 다시 만든다.
 */

/**
 * 우리가 페이지에 넣는 요소(번역 블록 등)에 붙이는 속성. 이 속성이 붙은 요소의 하위 전체가
 * 본문에서 빠지므로 원문을 감싸는 래퍼가 아닌, 새로 추가하는 요소에만 붙인다.
 */
export const OVERLAY_ATTRIBUTE = 'data-yomuko';

export interface TextSegment {
  readonly node: Text;
  /** 본문 텍스트 안의 범위 [start, end) */
  readonly start: number;
  readonly end: number;
  /** 노드 안에서 이 조각이 시작하는 위치. 조각 길이만큼 노드 글자와 1:1로 대응한다 */
  readonly nodeOffset: number;
}

export interface TextMap {
  readonly text: string;
  /** 본문 순서대로 정렬돼 있고 서로 겹치지 않는다. 공백을 접은 노드는 조각이 여럿이다 */
  readonly segments: readonly TextSegment[];
  /** 맵을 만든 기사 블록 */
  readonly roots: readonly Element[];
}

export interface DomPosition {
  readonly node: Text;
  readonly offset: number;
}

const SKIPPED = new Set([
  'rt', 'rp', 'rtc', 'script', 'style', 'template', 'noscript', 'button', 'select', 'option',
  'optgroup', 'datalist', 'textarea', 'input', 'audio', 'video', 'canvas', 'iframe', 'object',
  'embed', 'svg', 'math', 'img',
]); // prettier-ignore
/** 줄을 나누는 블록 요소 (번역 블록을 붙일 문단을 찾을 때도 쓴다) */
export const BLOCKS: ReadonlySet<string> = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details',
  'dialog', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'legend', 'li', 'main', 'menu', 'nav', 'ol',
  'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]); // prettier-ignore
const PRESERVE = new Set(['pre', 'textarea', 'listing', 'plaintext', 'xmp']);

/** CSS white-space: normal에서 접히는 공백 */
function isCollapsible(char: string): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '\f';
}

/** 줄 앞뒤에서 자르는 공백 (전각 공백 등 포함) */
function isEdgeSpace(char: string): boolean {
  return /\s/u.test(char);
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** 짝 없는 서로게이트를 U+FFFD로 바꾼다. 길이는 그대로다 */
function replaceLoneSurrogates(text: string): string {
  let result = '';
  for (let k = 0; k < text.length; k += 1) {
    const code = text.charCodeAt(k);
    if (isHighSurrogate(code) && isLowSurrogate(text.charCodeAt(k + 1))) {
      result += text.slice(k, k + 2);
      k += 1;
    } else {
      result += isHighSurrogate(code) || isLowSurrogate(code) ? '\ufffd' : text[k];
    }
  }
  return result;
}

interface MutableSegment {
  node: Text;
  start: number;
  end: number;
  nodeOffset: number;
}

class Builder {
  private text = '';
  private readonly segments: MutableSegment[] = [];
  private pendingBreak = false;
  // 마지막 글자. 긴 문자열을 글자마다 다시 읽지 않도록 따로 둔다
  private lastChar = '';

  lineBreak(): void {
    this.pendingBreak = true;
  }

  append(node: Text, preserve: boolean): void {
    const data = node.data;
    let open: MutableSegment | null = null;
    for (let k = 0; k < data.length; k += 1) {
      const char = data[k]!;
      if (!preserve && this.skips(char)) {
        open = null;
        continue;
      }
      if (this.pendingBreak) {
        this.resolveBreak();
        open = null;
      }
      if (open === null || open.end !== this.text.length) {
        open = { node, start: this.text.length, end: this.text.length, nodeOffset: k };
        this.segments.push(open);
      }
      this.lastChar = !preserve && isCollapsible(char) ? ' ' : char;
      this.text += this.lastChar;
      open.end = this.text.length;
    }
  }

  finish(roots: readonly Element[]): TextMap {
    this.trimTail();
    return {
      text: replaceLoneSurrogates(this.text),
      segments: this.segments.map((segment) => ({ ...segment })),
      roots: [...roots],
    };
  }

  /** 줄 앞, 또는 접은 공백 바로 뒤의 공백은 버린다 */
  private skips(char: string): boolean {
    if (this.text.length === 0 || this.pendingBreak) return isEdgeSpace(char);
    return isCollapsible(char) && this.lastChar === ' ';
  }

  private resolveBreak(): void {
    this.trimTail();
    if (this.text.length > 0) {
      this.text += '\n';
      this.lastChar = '\n';
    }
    this.pendingBreak = false;
  }

  /**
   * 줄 끝의 공백을 잘라낸다. 공백뿐인 조각을 통째로 버리면 그 앞에 넣었던 줄바꿈도 함께 버리도록
   * 매번 본문을 마지막 조각 끝에 맞춘다.
   */
  private trimTail(): void {
    for (;;) {
      const last = this.segments.at(-1);
      if (last === undefined) {
        this.text = '';
        this.lastChar = '';
        return;
      }
      const piece = this.text.slice(last.start, last.end);
      let keep = piece.length;
      while (keep > 0 && isEdgeSpace(piece[keep - 1]!)) keep -= 1;
      this.text = this.text.slice(0, last.start + keep);
      if (keep > 0) {
        last.end = last.start + keep;
        this.lastChar = piece[keep - 1]!;
        return;
      }
      this.segments.pop();
    }
  }
}

function isExcluded(element: Element): boolean {
  if (SKIPPED.has(element.localName) || element.hasAttribute('hidden')) return true;
  if (element.hasAttribute(OVERLAY_ATTRIBUTE)) return true;
  return element instanceof HTMLElement && element.style.display === 'none';
}

function walk(node: Node, builder: Builder, preserve: boolean): void {
  if (node.nodeType === Node.TEXT_NODE) {
    builder.append(node as Text, preserve);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const element = node as Element;
  if (isExcluded(element)) return;
  const name = element.localName;
  if (name === 'br') {
    builder.lineBreak();
    return;
  }
  const block = BLOCKS.has(name);
  const childPreserve = preserve || PRESERVE.has(name);
  if (block) builder.lineBreak();
  for (const child of element.childNodes) walk(child, builder, childPreserve);
  if (block) builder.lineBreak();
}

/** 기사 블록(제목 → 본문 순)으로 본문 텍스트와 오프셋 맵을 만든다 */
export function buildTextMap(blocks: readonly Element[]): TextMap {
  const builder = new Builder();
  for (const block of blocks) {
    builder.lineBreak();
    walk(block, builder, false);
  }
  return builder.finish(blocks);
}

/** 맵 글자와 노드 글자가 대응하는지: 같거나, 접은 공백이거나, 바꾼 서로게이트 */
function sameChar(mapped: string, original: string): boolean {
  if (mapped === original) return true;
  if (mapped === ' ') return isCollapsible(original);
  const code = original.charCodeAt(0);
  return mapped === '\ufffd' && (isHighSurrogate(code) || isLowSurrogate(code));
}

/** 조각이 아직 DOM과 맞는지 (노드가 문서에 붙어 있고 글자가 그대로인지) */
function isSegmentCurrent(map: TextMap, segment: TextSegment): boolean {
  const { node } = segment;
  const length = segment.end - segment.start;
  if (!node.isConnected || segment.nodeOffset + length > node.data.length) return false;
  for (let k = 0; k < length; k += 1) {
    const mapped = map.text[segment.start + k]!;
    if (!sameChar(mapped, node.data[segment.nodeOffset + k]!)) return false;
  }
  return true;
}

/** 맵을 만든 뒤 본문 텍스트 노드가 바뀌지 않았는지 */
export function isTextMapCurrent(map: TextMap): boolean {
  return map.segments.every((segment) => isSegmentCurrent(map, segment));
}

/**
 * 본문 오프셋 → DOM 위치. 'start'는 오프셋의 글자가 있는 노드(범위 시작용), 'end'는 바로 앞
 * 글자가 있는 노드의 끝(범위 끝용)을 고른다. 넣은 줄바꿈, 범위 밖, 맵이 낡은 경우는 null.
 */
export function toDomPosition(
  map: TextMap,
  offset: number,
  affinity: 'start' | 'end' = 'start',
): DomPosition | null {
  if (!Number.isInteger(offset)) return null;
  const { segments } = map;
  // start <= offset(시작 기준) 또는 start < offset(끝 기준)인 마지막 조각을 찾는다
  let low = 0;
  let high = segments.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const start = segments[middle]!.start;
    if (affinity === 'start' ? start <= offset : start < offset) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  const segment = segments[found];
  if (segment === undefined) return null;
  const inside = affinity === 'start' ? offset < segment.end : offset <= segment.end;
  if (!inside || !isSegmentCurrent(map, segment)) return null;
  return { node: segment.node, offset: segment.nodeOffset + (offset - segment.start) };
}

const indexCache = new WeakMap<TextMap, Map<Node, TextSegment[]>>();

function segmentsByNode(map: TextMap): Map<Node, TextSegment[]> {
  let index = indexCache.get(map);
  if (index === undefined) {
    index = new Map();
    for (const segment of map.segments) {
      const list = index.get(segment.node);
      if (list === undefined) index.set(segment.node, [segment]);
      else list.push(segment);
    }
    indexCache.set(map, index);
  }
  return index;
}

function textNodeOffset(map: TextMap, node: Node, offset: number): number | null {
  const list = segmentsByNode(map).get(node);
  if (list === undefined) return null;
  // 버린 공백 안의 위치는 앞 조각의 끝(첫 조각보다 앞이면 첫 조각의 시작)으로 붙인다
  const segment = list.findLast((s) => s.nodeOffset <= offset) ?? list[0]!;
  if (!isSegmentCurrent(map, segment)) return null;
  const local = Math.min(Math.max(offset - segment.nodeOffset, 0), segment.end - segment.start);
  return segment.start + local;
}

/**
 * 요소 안의 위치(caret API가 요소와 자식 번호로 돌려줄 때): 그 뒤로 처음 나오는 글자, 없으면 그 앞
 * 마지막 글자의 끝. 글자가 없는 자식(후리가나, br 등)은 건너뛴다. 기사 블록 밖의 요소면 null.
 */
function elementOffset(map: TextMap, element: Element, offset: number): number | null {
  if (!map.roots.some((root) => root === element || root.contains(element))) return null;
  const current = (child: Node) =>
    map.segments.filter(
      (s) => (s.node === child || child.contains(s.node)) && isSegmentCurrent(map, s),
    );
  const children = element.childNodes;
  for (let k = Math.max(offset, 0); k < children.length; k += 1) {
    const first = current(children[k]!)[0];
    if (first !== undefined) return first.start;
  }
  for (let k = Math.min(offset, children.length) - 1; k >= 0; k -= 1) {
    const last = current(children[k]!).at(-1);
    if (last !== undefined) return last.end;
  }
  return null;
}

/** DOM 위치(caret hit-test 결과 등) → 본문 오프셋. 맵에 없는 위치이거나 맵이 낡았으면 null */
export function toTextOffset(map: TextMap, node: Node, offset: number): number | null {
  if (node.nodeType === Node.ELEMENT_NODE) return elementOffset(map, node as Element, offset);
  return textNodeOffset(map, node, offset);
}
