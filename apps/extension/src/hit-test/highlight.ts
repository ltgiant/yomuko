import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { type Measure, measureClientRects } from './hit';

export type HighlightName = `yomuko-${string}`;

export const HIGHLIGHT_NAME: HighlightName = 'yomuko-hover';
const COLOR = 'rgba(255, 193, 7, 0.4)';

export interface Highlighter {
  /** CSS Custom Highlight API(ADR-3) 또는 쓸 수 없을 때의 오버레이 박스 */
  readonly kind: 'custom-highlight' | 'overlay';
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

/**
 * 하이라이트 하나를 처음에 한 번만 등록하고, 칠할 범위는 그 집합에 넣고 빼서 바꾼다.
 * Safari(WebKit)는 레지스트리에서 지우거나 새 하이라이트로 바꿀 때 예전 자리를 다시 그리지 않아
 * 하이라이트가 남았다(26.6.2에서 확인). 집합을 바꾸면 빠진 자리와 새 자리를 모두 다시 그린다.
 */
function customHighlighter(style: HTMLStyleElement, name: string): Highlighter {
  const registry = (globalThis.CSS as unknown as { highlights: Map<string, HighlightSet> })
    .highlights;
  const HighlightClass = (globalThis as unknown as { Highlight: new () => HighlightSet })
    .Highlight;
  const highlight = new HighlightClass();
  registry.set(name, highlight);
  return {
    kind: 'custom-highlight',
    show(ranges) {
      highlight.clear();
      for (const range of ranges ?? []) highlight.add(range);
    },
    destroy() {
      highlight.clear(); // 지우기 전에 비워 칠한 자리를 다시 그리게 한다
      registry.delete(name);
      style.remove();
    },
  };
}

/**
 * 범위의 줄별 사각형에 반투명 박스를 겹친다. 박스는 컨테이너 기준 좌표로 두고 그릴 때마다
 * 컨테이너 위치를 재서 보정한다(스크롤, body의 margin·position에 상관없이 맞는다).
 */
function overlayHighlighter(doc: Document, measure: Measure, color: string): Highlighter {
  const container = doc.createElement('yomuko-highlight');
  container.setAttribute(OVERLAY_ATTRIBUTE, '');
  container.style.cssText =
    'all:initial;position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;' +
    'z-index:2147483645';
  doc.documentElement.append(container);
  return {
    kind: 'overlay',
    show(ranges) {
      container.replaceChildren();
      if (ranges === null) return;
      const origin = container.getBoundingClientRect();
      for (const rect of ranges.flatMap((range) => measure(range))) {
        // 페이지의 div 규칙이 닿지 않도록 이름 없는 요소를 쓴다
        const box = doc.createElement('yomuko-box');
        box.style.cssText = `all:initial;position:absolute;background:${color};border-radius:2px`;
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
  return style ? customHighlighter(style, name) : overlayHighlighter(doc, measure, color);
}
