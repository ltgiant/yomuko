import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { type Measure, measureClientRects } from './hit';

export type HighlightName = `yomuko-${string}`;

export const HIGHLIGHT_NAME: HighlightName = 'yomuko-hover';
const COLOR = 'rgba(255, 193, 7, 0.4)';

export interface Highlighter {
  /**
   * CSS Custom Highlight API(ADR-3)와 ruby용 오버레이를 섞어 쓰는지('mixed'), 오버레이 박스만
   * 쓰는지('overlay'). 오버레이는 레이아웃이 바뀌면 다시 그려야 한다
   */
  readonly kind: 'custom-highlight' | 'mixed' | 'overlay';
  /** 범위들을 칠한다. null이면 지운다 */
  show(ranges: readonly Range[] | null): void;
  destroy(): void;
}

export interface HighlighterOptions {
  /** 하이라이트 이름. 단어(hover)와 문장(번역)처럼 동시에 쓰는 하이라이트는 이름이 달라야 한다 */
  name?: HighlightName;
  /** CSS 색 값 (내부 상수만 넘긴다) */
  color?: string;
  customHighlight?: boolean;
  measure?: Measure;
}

interface HighlightGlobals {
  Highlight?: unknown;
  CSS?: { highlights?: unknown };
}

/** CSS Custom Highlight API 지원 여부 (Chrome 105+, Safari 17.2+, Firefox 140+) */
export function supportsCustomHighlight(scope: HighlightGlobals = globalThis): boolean {
  return typeof scope.Highlight === 'function' && scope.CSS?.highlights != null;
}

/** ::highlight 규칙을 넣는다. 페이지 CSP가 막으면(sheet가 없음) null */
function injectHighlightStyle(doc: Document, name: string, color: string): HTMLStyleElement | null {
  const style = doc.createElement('style');
  style.id = `${name}-style`;
  style.setAttribute(OVERLAY_ATTRIBUTE, '');
  style.textContent = `::highlight(${name}) { background-color: ${color}; }`;
  (doc.head ?? doc.documentElement).append(style);
  if (style.sheet !== null) return style;
  style.remove();
  return null;
}

interface HighlightSet {
  add(range: Range): unknown;
  clear(): void;
}

function inRuby(node: Node): boolean {
  return (node instanceof Element ? node : node.parentElement)?.closest('ruby') != null;
}

/** 범위가 ruby(후리가나가 달린 글자)에 걸치는지 */
function touchesRuby(range: Range): boolean {
  if (inRuby(range.startContainer) || inRuby(range.endContainer)) return true;
  const root = range.commonAncestorContainer;
  const scope = root instanceof Element ? root : root.parentElement;
  return [...(scope?.querySelectorAll('ruby') ?? [])].some((ruby) => range.intersectsNode(ruby));
}

/**
 * 하이라이트 하나를 처음에 한 번만 등록하고, 칠할 범위는 그 집합에 넣고 빼서 바꾼다.
 * Safari(WebKit)는 레지스트리에서 지우거나 새 하이라이트로 바꿀 때 예전 자리를 다시 그리지 않아
 * 하이라이트가 남았다(26.6.2에서 확인). 집합을 바꾸면 빠진 자리와 새 자리를 모두 다시 그린다.
 *
 * ruby 본문 글자에는 WebKit이 ::highlight를 그리지 않아(iOS 26.2 시뮬레이터에서 확인, 대신 rt가
 * 칠해지기도 함) 그 범위만 오버레이 박스로 그린다. 오버레이 컨테이너는 처음 필요할 때 만든다.
 */
function customHighlighter(
  style: HTMLStyleElement,
  name: string,
  makeOverlay: () => Highlighter,
): Highlighter {
  const registry = (globalThis.CSS as unknown as { highlights: Map<string, HighlightSet> })
    .highlights;
  const HighlightClass = (globalThis as unknown as { Highlight: new () => HighlightSet })
    .Highlight;
  const highlight = new HighlightClass();
  registry.set(name, highlight);
  let overlay: Highlighter | null = null;
  let overlayShown = false;
  return {
    // ruby 범위를 오버레이로 그리는 동안만 다시 그리기가 필요하다. 아니면 같은 단어를 다시 칠하지
    // 않아 Safari의 다시 그리기를 줄인다
    get kind() {
      return overlayShown ? 'mixed' : 'custom-highlight';
    },
    show(ranges) {
      highlight.clear();
      const ruby: Range[] = [];
      for (const range of ranges ?? []) {
        if (touchesRuby(range)) ruby.push(range);
        else highlight.add(range);
      }
      if (ruby.length > 0) overlay ??= makeOverlay();
      overlay?.show(ruby.length > 0 ? ruby : null);
      overlayShown = ruby.length > 0;
    },
    destroy() {
      highlight.clear(); // 지우기 전에 비워 칠한 자리를 다시 그리게 한다
      registry.delete(name);
      style.remove();
      overlay?.destroy();
    },
  };
}

/**
 * 범위의 줄별 사각형에 반투명 박스를 겹친다. 박스는 컨테이너 기준 좌표로 두고 그릴 때마다
 * 컨테이너 위치를 재서 보정한다(스크롤, body의 margin·position에 상관없이 맞는다).
 */
export interface BoxHighlighter {
  /** 화면 좌표 사각형들을 칠한다. null이면 지운다 */
  show(rects: readonly DOMRectReadOnly[] | null): void;
  destroy(): void;
}

/**
 * 화면 좌표 사각형에 반투명 박스를 겹친다(이미지 속 글자처럼 DOM 범위가 없는 곳). 박스는 컨테이너
 * 기준 좌표로 두고 그릴 때마다 컨테이너 위치를 재서 보정한다(스크롤, body의 margin·position에
 * 상관없이 맞는다).
 */
export function createBoxHighlighter(doc: Document, color: string = COLOR): BoxHighlighter {
  const container = doc.createElement('yomuko-highlight');
  container.setAttribute(OVERLAY_ATTRIBUTE, '');
  container.style.cssText =
    'all:initial;position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;' +
    'z-index:2147483645';
  doc.documentElement.append(container);
  return {
    show(rects) {
      container.replaceChildren();
      if (rects === null) return;
      const origin = container.getBoundingClientRect();
      for (const rect of rects) {
        // 페이지의 div 규칙이 닿지 않도록 이름 없는 요소를 쓴다. all:initial은 컨테이너의
        // pointer-events:none을 물려받지 않으므로 다시 적는다 (박스가 포인터를 받으면 hover가 단어를 놓친다)
        const box = doc.createElement('yomuko-box');
        box.style.cssText = `all:initial;position:absolute;pointer-events:none;background:${color};border-radius:2px`;
        box.style.left = `${rect.left - origin.left}px`;
        box.style.top = `${rect.top - origin.top}px`;
        box.style.width = `${rect.width}px`;
        box.style.height = `${rect.height}px`;
        container.append(box);
      }
    },
    destroy() {
      container.remove();
    },
  };
}

/** 범위의 줄별 사각형에 박스를 겹친다 (CSS Custom Highlight를 쓸 수 없을 때) */
function overlayHighlighter(doc: Document, measure: Measure, color: string): Highlighter {
  const boxes = createBoxHighlighter(doc, color);
  return {
    kind: 'overlay',
    show(ranges) {
      boxes.show(ranges === null ? null : ranges.flatMap((range) => measure(range)));
    },
    destroy() {
      boxes.destroy();
    },
  };
}

export function createHighlighter(
  doc: Document,
  {
    name = HIGHLIGHT_NAME,
    color = COLOR,
    customHighlight = supportsCustomHighlight(),
    measure = measureClientRects,
  }: HighlighterOptions = {},
): Highlighter {
  const style = customHighlight ? injectHighlightStyle(doc, name, color) : null;
  const overlay = () => overlayHighlighter(doc, measure, color);
  return style ? customHighlighter(style, name, overlay) : overlay();
}
