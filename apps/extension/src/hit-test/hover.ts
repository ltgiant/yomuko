import { OVERLAY_ATTRIBUTE, type TextMap } from '../text/text-map';
import { type Highlighter, createHighlighter } from './highlight';
import { type Hit, hitTest } from './hit';
import type { TokenIndex } from './tokens';

/** 팝업 호스트의 OVERLAY_ATTRIBUTE 값. 이 위에서는 지금 단어를 유지한다 */
export const POPUP_UI = 'popup';

export interface HoverOptions {
  doc: Document;
  map: TextMap;
  index: TokenIndex;
  /** 무효화되면 추적을 멈추고 하이라이터를 없앤다(넘겨받은 하이라이터도 이쪽이 정리한다) */
  signal: AbortSignal;
  /** 가리키는 단어가 바뀔 때마다 (없어지면 null) */
  onChange(hit: Hit | null): void;
  highlighter?: Highlighter;
  hit?: (doc: Document, map: TextMap, index: TokenIndex, x: number, y: number) => Hit | null;
  /** 포인터 이동을 프레임당 한 번으로 줄인다 */
  schedule?: (callback: () => void) => void;
}

/** 포인터 아래의 우리 UI: 팝업이면 'popup', 툴바 등이면 'other' */
function ourUiUnder(event: Event): 'popup' | 'other' | null {
  for (const target of event.composedPath()) {
    if (target instanceof Element && target.hasAttribute(OVERLAY_ATTRIBUTE)) {
      return target.getAttribute(OVERLAY_ATTRIBUTE) === POPUP_UI ? 'popup' : 'other';
    }
  }
  return null;
}

/**
 * 마우스·펜이 가리키는 단어를 추적해 하이라이트한다 (task 3.4). 터치는 탭 UX(iOS 로드맵)에서
 * 따로 다룬다.
 */
export function startHoverTracking({
  doc,
  map,
  index,
  signal,
  onChange,
  highlighter: given,
  hit = hitTest,
  schedule = (callback) => requestAnimationFrame(callback),
}: HoverOptions): void {
  if (signal.aborted) return;
  const highlighter = given ?? createHighlighter(doc);
  let current: Hit | null = null;
  let pending: { x: number; y: number } | null = null;

  const update = (next: Hit | null): void => {
    if (next?.token.i === current?.token.i) {
      // 같은 단어여도 리플로(폰트·줌)로 위치가 바뀌었을 수 있으니 오버레이는 다시 그린다
      if (next !== null && highlighter.kind === 'overlay') highlighter.show(next.ranges);
      current = next ?? current;
      return;
    }
    current = next;
    highlighter.show(next?.ranges ?? null);
    onChange(next);
  };

  doc.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      const ui = ourUiUnder(event);
      if (ui !== null) {
        pending = null;
        // 팝업으로 옮겨 가는 동안은 단어를 유지하고, 툴바 위에서는 지운다
        if (ui === 'other') update(null);
        return;
      }
      const scheduled = pending !== null;
      pending = { x: event.clientX, y: event.clientY };
      if (scheduled) return;
      schedule(() => {
        const point = pending;
        pending = null;
        if (point === null || signal.aborted) return;
        update(hit(doc, map, index, point.x, point.y));
      });
    },
    { passive: true, signal },
  );
  doc.addEventListener(
    'pointerout',
    (event) => {
      if (event.relatedTarget !== null) return;
      pending = null; // 이미 예약된 프레임이 창 밖에서 단어를 되살리지 않게
      update(null);
    },
    { signal },
  );
  doc.defaultView?.addEventListener(
    'resize',
    () => {
      if (current !== null) highlighter.show(current.ranges);
    },
    { passive: true, signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      pending = null;
      highlighter.destroy();
    },
    { once: true },
  );
}
