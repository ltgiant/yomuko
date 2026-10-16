import type { Analysis } from '@yomuko/contracts';
import type { Hit } from '../hit-test/hit';
import { type HoverOptions, startHoverTracking } from '../hit-test/hover';
import { indexTokens } from '../hit-test/tokens';
import type { TextMap } from '../text/text-map';
import { type PopupModel, buildPopupModel } from './model';
import { type Popup, createPopup } from './popup';

// 단어에서 카드로 옮겨 가는 동안 지나는 빈틈에서 바로 닫히지 않게 조금 기다린다
const CLOSE_DELAY_MS = 200;
// 줄을 훑으며 지나가는 단어마다 카드가 깜빡이지 않게, 잠시 머문 단어만 연다
const OPEN_DELAY_MS = 80;

export interface DictionaryPopupOptions {
  doc: Document;
  map: TextMap;
  /** 토큰은 바뀌지 않는다. setAnalysis로는 풀이(gloss)만 갱신된다 */
  analysis: Analysis;
  /** 무효화되면 팝업·하이라이트를 없애고 멈춘다 (넘겨받은 팝업도 이쪽이 정리한다) */
  signal: AbortSignal;
  /** 사전 출처 페이지. null이면 팝업에 넣지 않는다 (popup.ts CardOptions) */
  creditsUrl: string | null;
  popup?: Popup;
  track?: (options: HoverOptions) => void;
  closeDelayMs?: number;
  openDelayMs?: number;
  /** 팝업을 붙일 단어의 사각형 (빈 사각형이면 보이지 않는 단어) */
  anchorOf?: (ranges: readonly Range[]) => DOMRectReadOnly;
  /** 스크롤·리사이즈 때 위치 다시 맞추기를 프레임당 한 번으로 줄인다 */
  schedule?: (callback: () => void) => void;
}

export interface DictionaryPopup {
  /** 문맥 풀이가 도착하는 등 분석이 갱신됐을 때. 열린 카드는 내용만 바꾼다 */
  setAnalysis(next: Analysis): void;
}

function unionRect(ranges: readonly Range[]): DOMRectReadOnly {
  const rects = ranges.map((range) => range.getBoundingClientRect());
  if (rects.length === 0) return new DOMRect();
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.right));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  return DOMRect.fromRect({ x: left, y: top, width: right - left, height: bottom - top });
}

const isEmpty = (rect: DOMRectReadOnly) => rect.width === 0 && rect.height === 0;

/** 단어 팝업 사전 (F2, task 3.5): 가리키는 단어의 팝업을 열고 닫는다 */
export function startDictionaryPopup({
  doc,
  map,
  analysis: initial,
  signal,
  creditsUrl,
  popup: given,
  track = startHoverTracking,
  closeDelayMs = CLOSE_DELAY_MS,
  openDelayMs = OPEN_DELAY_MS,
  anchorOf = unionRect,
  schedule = (callback) => requestAnimationFrame(callback),
}: DictionaryPopupOptions): DictionaryPopup {
  let analysis = initial;
  if (signal.aborted) {
    given?.destroy();
    return { setAnalysis: (next) => void (analysis = next) };
  }

  const popup = given ?? createPopup(doc, { creditsUrl });
  const view = doc.defaultView;
  let pointed: Hit | null = null; // hover 추적이 지금 가리키는 단어
  let shown: { hit: Hit; model: PopupModel } | null = null; // 팝업에 보이는 단어
  let dismissed: number | null = null; // Esc로 닫은 단어 (다른 단어로 갈 때까지 다시 열지 않음)
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let repositionPending = false;

  const close = (): void => {
    popup.hide();
    shown = null;
  };
  const cancelClose = (): void => clearTimeout(closeTimer);
  const scheduleClose = (): void => {
    cancelClose();
    closeTimer = setTimeout(() => {
      if (pointed === null) close(); // 카드에서 단어로 돌아왔으면 그대로 둔다
    }, closeDelayMs);
  };
  const open = (hit: Hit): void => {
    const anchor = anchorOf(hit.ranges);
    if (isEmpty(anchor)) return;
    const model = buildPopupModel(hit.token, analysis);
    shown = { hit, model };
    popup.show(model, anchor);
  };
  const reposition = (): void => {
    if (shown === null || !popup.isOpen()) return;
    const anchor = anchorOf(shown.hit.ranges);
    const offscreen = view !== null && (anchor.bottom < 0 || anchor.top > view.innerHeight);
    if (isEmpty(anchor) || offscreen) close();
    else popup.move(anchor);
  };
  const scheduleReposition = (): void => {
    if (repositionPending) return;
    repositionPending = true;
    schedule(() => {
      repositionPending = false;
      if (!signal.aborted) reposition();
    });
  };

  track({
    doc,
    map,
    index: indexTokens(analysis.tokens),
    signal,
    onChange: (hit) => {
      pointed = hit;
      clearTimeout(openTimer);
      if (hit === null) {
        dismissed = null;
        scheduleClose();
        return;
      }
      cancelClose();
      if (hit.token.i === dismissed) return;
      dismissed = null;
      if (hit.token.i === shown?.hit.token.i && popup.isOpen()) return; // 같은 카드
      openTimer = setTimeout(() => {
        if (!signal.aborted && pointed === hit) open(hit);
      }, openDelayMs);
    },
  });

  popup.host.addEventListener('pointerenter', cancelClose, { signal });
  popup.host.addEventListener('pointerleave', scheduleClose, { signal });
  doc.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !popup.isOpen()) return;
      cancelClose();
      // 단어 위에서 닫았을 때만 그 단어를 막는다. 카드 위에서 닫았으면 단어로 돌아오면 다시 연다
      dismissed = pointed !== null && pointed.token.i === shown?.hit.token.i ? pointed.token.i : null;
      close();
    },
    { signal },
  );
  doc.addEventListener('scroll', scheduleReposition, { capture: true, passive: true, signal });
  view?.addEventListener('resize', scheduleReposition, { passive: true, signal });
  signal.addEventListener(
    'abort',
    () => {
      cancelClose();
      clearTimeout(openTimer);
      popup.destroy();
    },
    { once: true },
  );

  return {
    setAnalysis(next) {
      analysis = next;
      if (signal.aborted || shown === null || !popup.isOpen()) return;
      const model = buildPopupModel(shown.hit.token, next);
      // 폴링으로 같은 상태가 반복돼도 카드(스크롤·선택)를 다시 만들지 않는다
      if (JSON.stringify(model) === JSON.stringify(shown.model)) return;
      shown = { hit: shown.hit, model };
      popup.update(model);
    },
  };
}
