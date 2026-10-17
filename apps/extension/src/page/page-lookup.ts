import type { Analysis, Token } from '@yomuko/contracts';
import {
  type BoxHighlighter,
  type Highlighter,
  createBoxHighlighter,
  createHighlighter,
} from '../hit-test/highlight';
import { type CaretPosition, type Hit, caretFromPoint, hitTest } from '../hit-test/hit';
import { POPUP_UI } from '../hit-test/hover';
import type { ImageLookup } from '../image-text/image-lookup';
import { indexTokens, type TokenIndex } from '../hit-test/tokens';
import { buildPopupModel } from '../popup/model';
import { type Popup, createPopup } from '../popup/popup';
import {
  BLOCKS,
  OVERLAY_ATTRIBUTE,
  type TextMap,
  buildTextMap,
  isTextMapCurrent,
  toTextOffset,
} from '../text/text-map';

/**
 * 기사가 아닌 모든 페이지의 단어 팝업 (ADR-9, task L6). 미리 분석하지 않고, 탭하거나(터치) 마우스를
 * 잠시 올린 자리의 문단만 그때 로컬 사전으로 분석해 문단별로 기억한다. 아주 긴 문단은 가리킨 자리
 * 주변의 문장들만 분석한다.
 *
 * 터치에서 링크 안의 일본어는 첫 탭에 뜻을 보여 주고 이동을 막으며, 같은 링크를 다시 탭하면 이동한다
 * (터치 화면의 "한 번은 미리보기, 두 번째는 열기"). 버튼·입력란의 탭은 페이지 동작에 맡긴다.
 */

// 한 번에 분석하는 글 길이 상한 (긴 문단은 가리킨 자리 주변만)
export const MAX_WINDOW = 1200;
// 문단으로 보기에 너무 큰 요소(본문 전체가 한 div인 페이지)는 더 작은 조상을 쓴다
const MAX_BLOCK_TEXT = 20_000;
const HOVER_DELAY_MS = 120;
const TAP_SLOP_PX = 10;
const TAP_MAX_MS = 500;
const JAPANESE = /[ぁ-ヿ㐀-鿿]/u;
const CONTROLS = 'button, input, textarea, select, label, summary, [contenteditable], [role="button"]';
const LINKS = 'a[href], [role="link"]';
// 첫 탭 뒤 이 시간 안에 같은 링크를 다시 탭하면 따라간다
const SECOND_TAP_MS = 5_000;

export interface PageLookupOptions {
  doc: Document;
  signal: AbortSignal;
  /** 서비스 워커의 로컬 분석. 실패하면 null */
  analyze(text: string): Promise<Analysis | null>;
  /** 사전 모드가 켜져 있는지 (설정 화면) */
  isEnabled(): boolean;
  /** 이미지 속 글자 읽기 (켜져 있으면 이미지 위에서는 이쪽을 먼저 본다) */
  images?: ImageLookup;
  popup?: Popup;
  highlighter?: Highlighter;
  /** 이미지 속 단어의 하이라이트 (DOM 범위가 없어 박스로 그린다) */
  boxes?: BoxHighlighter;
  caret?: (doc: Document, x: number, y: number) => CaretPosition | null;
  hit?: (doc: Document, map: TextMap, index: TokenIndex, x: number, y: number) => Hit | null;
  anchorOf?: (ranges: readonly Range[]) => DOMRectReadOnly;
  hoverDelayMs?: number;
  now?: () => number;
  /** 사용자가 실제로 한 입력인지. 페이지가 만든 가짜 포인터 이벤트로 이미지 글자를 캐내지 못하게 한다 */
  trusted?: (event: Event) => boolean;
}

/** 텍스트 노드가 속한 문단 요소. 우리 UI 안이면 null */
export function blockFor(node: Node): Element | null {
  let element = node instanceof Element ? node : node.parentElement;
  if (element === null || element.closest(`[${OVERLAY_ATTRIBUTE}]`) !== null) return null;
  let candidate: Element | null = element;
  while (candidate !== null && !BLOCKS.has(candidate.localName)) candidate = candidate.parentElement;
  candidate ??= node.ownerDocument?.body ?? null;
  if (candidate === null) return null;
  // 문단치고 너무 크면 가리킨 자리에서 위로 올라가며 상한 안의 가장 큰 조상
  if ((candidate.textContent ?? '').length <= MAX_BLOCK_TEXT) return candidate;
  let best: Element | null = null;
  for (; element !== null && element !== candidate; element = element.parentElement) {
    if ((element.textContent ?? '').length > MAX_BLOCK_TEXT) break;
    best = element;
  }
  return best;
}

const SENTENCE_END = /[。！？!?\n]/u;

/** offset 주변에서 분석할 범위. 짧으면 전체, 길면 문장 끝에서 자른 MAX_WINDOW 이내 */
export function textWindow(text: string, offset: number): { start: number; end: number } {
  if (text.length <= MAX_WINDOW) return { start: 0, end: text.length };
  const half = MAX_WINDOW / 2;
  let start = Math.max(0, Math.min(offset - half, text.length - MAX_WINDOW));
  let end = Math.min(text.length, start + MAX_WINDOW);
  // 앞쪽은 다음 문장 시작으로, 뒤쪽은 문장 끝까지 (가리킨 자리를 넘지 않게)
  for (let k = start; k < Math.min(offset, start + half); k += 1) {
    if (start > 0 && SENTENCE_END.test(text[k - 1] ?? '')) {
      start = k;
      break;
    }
  }
  for (let k = end; k > Math.max(offset + 1, end - half); k -= 1) {
    if (end < text.length && SENTENCE_END.test(text[k - 1] ?? '')) {
      end = k;
      break;
    }
  }
  return { start, end };
}

/** 분석 결과의 위치를 문단 전체 기준으로 옮긴다 */
function shift(analysis: Analysis, by: number): Analysis {
  if (by === 0) return analysis;
  return {
    ...analysis,
    tokens: analysis.tokens.map((t) => ({ ...t, start: t.start + by, end: t.end + by })),
    sentences: analysis.sentences.map((s) => ({ ...s, start: s.start + by, end: s.end + by })),
  };
}

interface Analyzed {
  readonly start: number;
  readonly end: number;
  readonly analysis: Analysis;
  readonly index: TokenIndex;
}

interface BlockEntry {
  map: TextMap;
  windows: Promise<Analyzed | null>[];
  ranges: { start: number; end: number }[];
}

/** 팝업에 보이는 단어. 페이지 글자면 DOM 범위, 이미지 글자면 사각형만 있다 */
interface Shown {
  readonly token: Token;
  readonly ranges: readonly Range[] | null;
  rects(): readonly DOMRectReadOnly[];
}

function unionRect(ranges: readonly Range[]): DOMRectReadOnly {
  return unionOf(ranges.map((range) => range.getBoundingClientRect()));
}

function unionOf(rects: readonly DOMRectReadOnly[]): DOMRectReadOnly {
  if (rects.length === 0) return new DOMRect();
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.right));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  return DOMRect.fromRect({ x: left, y: top, width: right - left, height: bottom - top });
}

function ourUi(event: Event): 'popup' | 'other' | null {
  for (const target of event.composedPath()) {
    if (target instanceof Element && target.hasAttribute(OVERLAY_ATTRIBUTE)) {
      return target.getAttribute(OVERLAY_ATTRIBUTE) === POPUP_UI ? 'popup' : 'other';
    }
  }
  return null;
}

function closestOnPath(event: Event, selector: string): Element | null {
  for (const target of event.composedPath()) {
    if (target instanceof Element && target.matches(selector)) return target;
  }
  return null;
}

/** caret 바로 앞뒤 글자가 일본어인지 (링크 이동을 막을지 정할 때 동기로 본다) */
function japaneseAt(position: CaretPosition | null): boolean {
  if (position === null || position.node.nodeType !== Node.TEXT_NODE) return false;
  const data = (position.node as Text).data;
  return JAPANESE.test(data.slice(Math.max(0, position.offset - 1), position.offset + 1));
}

export function startPageLookup({
  doc,
  signal,
  analyze,
  isEnabled,
  images,
  popup: givenPopup,
  highlighter: givenHighlighter,
  boxes: givenBoxes,
  caret = caretFromPoint,
  hit = hitTest,
  anchorOf = unionRect,
  hoverDelayMs = HOVER_DELAY_MS,
  now = () => performance.now(),
  trusted = (event) => event.isTrusted,
}: PageLookupOptions): void {
  if (signal.aborted) return;
  let popup: Popup | null = givenPopup ?? null;
  let highlighter: Highlighter | null = givenHighlighter ?? null;
  let boxes: BoxHighlighter | null = givenBoxes ?? null;
  const blocks = new WeakMap<Element, BlockEntry>();
  let request = 0;
  let shown: Shown | null = null;
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  let touchStart: { x: number; y: number; at: number } | null = null;
  // 첫 탭에서 뜻을 보여 준 링크 (다시 탭하면 이동)
  let previewedLink: { element: Element; at: number } | null = null;
  let blockClickOn: Element | null = null;

  const close = (): void => {
    if (shown === null && popup === null) return;
    shown = null;
    highlighter?.show(null);
    boxes?.show(null);
    popup?.hide();
  };

  const anchorFor = (current: Shown): DOMRectReadOnly =>
    current.ranges ? anchorOf(current.ranges) : unionOf(current.rects());

  const show = (next: Shown, analysis: Analysis): void => {
    if (shown?.token === next.token && popup?.isOpen()) return;
    const anchor = anchorFor(next);
    if (anchor.width === 0 && anchor.height === 0) return close();
    popup ??= createPopup(doc, { creditsUrl: null });
    if (next.ranges) {
      boxes?.show(null);
      highlighter ??= createHighlighter(doc);
      highlighter.show(next.ranges);
    } else {
      highlighter?.show(null);
      boxes ??= createBoxHighlighter(doc);
      boxes.show(next.rects());
    }
    shown = next;
    popup.show(buildPopupModel(next.token, analysis), anchor);
  };

  const entryFor = (block: Element): BlockEntry => {
    const cached = blocks.get(block);
    if (cached && isTextMapCurrent(cached.map)) return cached;
    const entry: BlockEntry = { map: buildTextMap([block]), windows: [], ranges: [] };
    blocks.set(block, entry);
    return entry;
  };

  const analyzed = (entry: BlockEntry, offset: number): Promise<Analyzed | null> => {
    const k = entry.ranges.findIndex(
      (r) => offset >= r.start && offset < r.end && (r.start === 0 || offset - r.start > 20),
    );
    if (k >= 0) return entry.windows[k]!;
    const window = textWindow(entry.map.text, offset);
    const text = entry.map.text.slice(window.start, window.end);
    const pending = (JAPANESE.test(text) ? analyze(text) : Promise.resolve(null)).then(
      (result): Analyzed | null => {
        if (result === null) return null;
        const analysis = shift(result, window.start);
        return { ...window, analysis, index: indexTokens(analysis.tokens) };
      },
      () => null,
    );
    entry.ranges.push(window);
    entry.windows.push(pending);
    return pending;
  };

  const lookupAt = async (x: number, y: number): Promise<void> => {
    const mine = (request += 1);
    if (!isEnabled()) return close();
    // 이미지 위면 이미지 속 글자부터 (아직 읽지 않았으면 그때 읽는다)
    const fromImage = images ? await images.hitAt(x, y, { wait: true }) : null;
    if (mine !== request || signal.aborted) return;
    if (fromImage) {
      return show({ token: fromImage.token, ranges: null, rects: fromImage.rects }, fromImage.analysis);
    }
    const position = caret(doc, x, y);
    const block = position && blockFor(position.node);
    if (!position || !block) return close();
    const entry = entryFor(block);
    const offset = toTextOffset(entry.map, position.node, position.offset) ?? 0;
    const result = await analyzed(entry, offset);
    if (mine !== request || signal.aborted) return;
    const found = result && hit(doc, entry.map, result.index, x, y);
    if (!result || !found) return close();
    const ranges = found.ranges;
    show(
      {
        token: found.token,
        ranges,
        rects: () => ranges.flatMap((range) => [...range.getClientRects()]),
      },
      result.analysis,
    );
  };

  doc.addEventListener(
    'pointerdown',
    (event) => {
      // 새 터치가 시작되면 지난 탭의 '클릭 막기'는 끝난다 (iOS는 화면이 바뀐 탭의 click을 보내지 않아
      // 남아 있으면 다음 탭의 링크 이동을 막는다)
      blockClickOn = null;
      touchStart =
        trusted(event) && event.pointerType === 'touch' && event.isPrimary && ourUi(event) === null
          ? { x: event.clientX, y: event.clientY, at: now() }
          : null;
    },
    { passive: true, signal },
  );
  doc.addEventListener('pointercancel', () => void (touchStart = null), { passive: true, signal });
  doc.addEventListener(
    'pointerup',
    (event) => {
      const start = touchStart;
      touchStart = null;
      if (event.pointerType !== 'touch' || !event.isPrimary || start === null) return;
      const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (moved > TAP_SLOP_PX || now() - start.at > TAP_MAX_MS || !trusted(event)) return;
      // 버튼·입력란은 페이지 동작에 맡긴다
      if (closestOnPath(event, CONTROLS)) {
        request += 1;
        return close();
      }
      const link = closestOnPath(event, LINKS);
      if (link) {
        const again = previewedLink?.element === link && now() - previewedLink.at < SECOND_TAP_MS;
        const { clientX: x, clientY: y } = event;
        // 이미지는 이미 읽은 것만 안다. iOS는 미리 읽지 않으므로 링크 안 이미지는 첫 탭에 이동한다
        const japanese = japaneseAt(caret(doc, x, y)) || (images?.japaneseAt(x, y) ?? false);
        if (again || !isEnabled() || !japanese) {
          previewedLink = null;
          return; // 링크로 이동한다
        }
        previewedLink = { element: link, at: now() };
        blockClickOn = link;
      }
      void lookupAt(event.clientX, event.clientY);
    },
    { passive: true, signal },
  );
  // 첫 탭의 링크 이동만 막는다 (캡처 단계라 페이지의 라우터보다 먼저)
  doc.addEventListener(
    'click',
    (event) => {
      const link = blockClickOn;
      blockClickOn = null;
      if (link && event.composedPath().includes(link)) event.preventDefault();
    },
    { capture: true, signal },
  );
  doc.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch' || !trusted(event)) return;
      clearTimeout(hoverTimer);
      if (ourUi(event) === 'popup') return; // 카드로 옮겨 가는 중
      const { clientX: x, clientY: y } = event;
      hoverTimer = setTimeout(() => void lookupAt(x, y), hoverDelayMs);
    },
    { passive: true, signal },
  );
  doc.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') close();
    },
    { signal },
  );
  doc.addEventListener(
    'scroll',
    () => {
      if (shown === null || popup === null) return;
      const anchor = anchorFor(shown);
      const view = doc.defaultView;
      const gone = anchor.width === 0 && anchor.height === 0; // 이미지가 페이지에서 빠졌다
      if (gone || (view && (anchor.bottom < 0 || anchor.top > view.innerHeight))) close();
      else {
        popup.move(anchor);
        if (shown.ranges === null) boxes?.show(shown.rects());
        else if (highlighter?.kind !== 'custom-highlight') highlighter?.show(shown.ranges);
      }
    },
    { capture: true, passive: true, signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(hoverTimer);
      request += 1;
      popup?.destroy();
      highlighter?.destroy();
      boxes?.destroy();
    },
    { once: true },
  );
}
