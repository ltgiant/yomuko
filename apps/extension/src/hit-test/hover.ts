import { OVERLAY_ATTRIBUTE, type TextMap } from '../text/text-map';
import { type Highlighter, createHighlighter } from './highlight';
import { type Hit, hitTest } from './hit';
import type { TokenIndex } from './tokens';

/** 팝업 호스트의 OVERLAY_ATTRIBUTE 값. 이 위에서는 지금 단어를 유지한다 */
export const POPUP_UI = 'popup';

// 이보다 많이 움직이면 스크롤, 오래 누르면 텍스트 선택으로 보고 탭으로 치지 않는다
const TAP_SLOP_PX = 10;
const TAP_MAX_MS = 500;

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
  now?: () => number;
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
 * 마우스·펜이 가리키는 단어를 추적해 하이라이트한다 (task 3.4). 터치는 탭한 단어를 고르고,
 * 단어 바깥을 탭하면 지운다 (task L4).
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
  now = () => performance.now(),
}: HoverOptions): void {
  if (signal.aborted) return;
  const highlighter = given ?? createHighlighter(doc);
  let current: Hit | null = null;
  let pending: { x: number; y: number } | null = null;
  let touchStart: { x: number; y: number; at: number } | null = null;

  const update = (next: Hit | null): void => {
    if (next?.token.i === current?.token.i) {
      // 같은 단어여도 리플로(폰트·줌)로 위치가 바뀌었을 수 있으니 오버레이는 다시 그린다
      if (next !== null && highlighter.kind !== 'custom-highlight') highlighter.show(next.ranges);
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
    'pointerdown',
    (event) => {
      // 두 번째 손가락(핀치)은 탭이 아니다
      touchStart =
        event.pointerType === 'touch' && event.isPrimary && ourUiUnder(event) === null
          ? { x: event.clientX, y: event.clientY, at: now() }
          : null;
    },
    { passive: true, signal },
  );
  doc.addEventListener(
    'pointercancel',
    () => {
      touchStart = null; // 브라우저가 스크롤·확대로 가져간 터치
    },
    { passive: true, signal },
  );
  doc.addEventListener(
    'pointerup',
    (event) => {
      const start = touchStart;
      touchStart = null;
      if (event.pointerType !== 'touch' || !event.isPrimary || start === null) return;
      const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (moved > TAP_SLOP_PX || now() - start.at > TAP_MAX_MS) return;
      pending = null;
      // 누르는 동안 관성 스크롤로 글이 움직였을 수 있으니 뗀 자리에서 찾는다
      update(hit(doc, map, index, event.clientX, event.clientY));
    },
    { passive: true, signal },
  );
  doc.addEventListener(
    'pointerout',
    (event) => {
      // 손가락을 떼면 포인터가 페이지를 떠나지만, 탭한 단어는 다른 곳을 탭할 때까지 둔다
      if (event.relatedTarget !== null || event.pointerType === 'touch') return;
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
