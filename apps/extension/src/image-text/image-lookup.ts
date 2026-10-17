import type { Analysis, Token } from '@yomuko/contracts';
import { caretFromPoint } from '../hit-test/hit';
import { tokenAt } from '../hit-test/tokens';
import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { boxesFor, charAt, fitImage, type ImageFit } from './layout';
import type { ImageTextEntry, ImageTextStore } from './store';

/**
 * 웹페이지 이미지 속 글자 읽기: 좌표 아래 이미지의 OCR 글자에서 단어를 찾는다. 글자 층을 페이지에
 * 깔지 않고 좌표로 계산하므로 이미지 클릭·드래그 같은 페이지 동작을 건드리지 않는다.
 */

export interface ImageHit {
  readonly token: Token;
  readonly analysis: Analysis;
  /** 단어의 화면 사각형 (이미지가 움직이면 다시 부른다) */
  rects(): DOMRectReadOnly[];
}

export interface ImageLookup {
  /** 좌표 아래 이미지 글자의 단어. wait이면 OCR이 끝날 때까지 기다린다 */
  hitAt(x: number, y: number, options: { wait: boolean }): Promise<ImageHit | null>;
  /** 이미 읽은 이미지에서 좌표 아래가 일본어 글자인지 (링크 첫 탭을 막을지 동기로 정할 때) */
  japaneseAt(x: number, y: number): boolean;
}

export interface ImageLookupOptions {
  doc: Document;
  store: ImageTextStore;
  isEnabled(): boolean;
  /** 좌표 아래 요소들 (위에서부터). 기본은 document.elementsFromPoint */
  elementsAt?: (x: number, y: number) => readonly Element[];
  /** 좌표에 페이지 글자가 그려져 있는지 (이미지 위에 얹힌 캡션·배너는 글자 쪽이 이긴다) */
  textAt?: (x: number, y: number) => boolean;
}

// 글자가 들어 있을 만한 크기 (원본 픽셀 / 화면 CSS 픽셀)
const MIN_NATURAL = { width: 48, height: 16 };
const MIN_RENDERED = { width: 40, height: 14 };
// 서비스 워커가 받는 주소 길이 상한과 같다
const MAX_URL_LENGTH = 4096;

/** 읽을 이미지 주소 (srcset이면 실제로 고른 것) */
export function imageUrl(img: HTMLImageElement): string {
  return img.currentSrc || img.src;
}

/** 다 받은 래스터 이미지이고 글자가 있을 만큼 큰지. SVG·blob:·data: 주소는 읽지 않는다 */
export function isReadableImage(img: HTMLImageElement): boolean {
  const url = imageUrl(img);
  if (!/^https?:/i.test(url) || url.length > MAX_URL_LENGTH || /\.svg(?:[?#]|$)/i.test(url)) return false;
  if (!img.complete || img.naturalWidth < MIN_NATURAL.width || img.naturalHeight < MIN_NATURAL.height) {
    return false;
  }
  const rect = img.getBoundingClientRect();
  return rect.width >= MIN_RENDERED.width && rect.height >= MIN_RENDERED.height;
}

function px(value: string): number {
  return Number.parseFloat(value) || 0;
}

/** 이미지 내용이 화면에 그려진 방식 (테두리·안쪽 여백을 뺀 상자와 object-fit) */
function fitOf(img: HTMLImageElement, entry: ImageTextEntry): ImageFit {
  const rect = img.getBoundingClientRect();
  const style = img.ownerDocument.defaultView?.getComputedStyle(img);
  const left = style ? px(style.borderLeftWidth) + px(style.paddingLeft) : 0;
  const top = style ? px(style.borderTopWidth) + px(style.paddingTop) : 0;
  const right = style ? px(style.borderRightWidth) + px(style.paddingRight) : 0;
  const bottom = style ? px(style.borderBottomWidth) + px(style.paddingBottom) : 0;
  return fitImage(
    {
      left: rect.left + left,
      top: rect.top + top,
      width: Math.max(0, rect.width - left - right),
      height: Math.max(0, rect.height - top - bottom),
    },
    entry.text.width,
    entry.text.height,
    style?.objectFit || 'fill',
  );
}

/** 좌표에 실제로 글자가 그려져 있는지 (caret이 가리키는 글자의 사각형이 좌표를 담는지) */
export function visibleTextAt(doc: Document, x: number, y: number): boolean {
  const position = caretFromPoint(doc, x, y);
  if (position === null || position.node.nodeType !== Node.TEXT_NODE) return false;
  const text = position.node as Text;
  for (const k of [position.offset - 1, position.offset]) {
    if (k < 0 || k >= text.length || !/\S/.test(text.data[k]!)) continue;
    const range = doc.createRange();
    range.setStart(text, k);
    range.setEnd(text, k + 1);
    for (const r of range.getClientRects()) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
  }
  return false;
}

export function createImageLookup({
  doc,
  store,
  isEnabled,
  elementsAt = (x, y) => doc.elementsFromPoint(x, y),
  textAt = (x, y) => visibleTextAt(doc, x, y),
}: ImageLookupOptions): ImageLookup {
  /** 좌표 아래의 읽을 수 있는 이미지 (우리 UI 위거나 그 위에 페이지 글자가 있으면 없음) */
  const imageAt = (x: number, y: number): HTMLImageElement | null => {
    let covered = false;
    for (const element of elementsAt(x, y)) {
      if (element.closest(`[${OVERLAY_ATTRIBUTE}]`)) return null;
      if (element instanceof HTMLImageElement) {
        // 이미지를 덮은 요소가 있으면 그 자리에 글자가 그려져 있는지 본다 (투명한 링크 덮개는 통과)
        if (covered && textAt(x, y)) return null;
        return isReadableImage(element) ? element : null;
      }
      covered = true;
    }
    return null;
  };

  const hitIn = (img: HTMLImageElement, entry: ImageTextEntry, x: number, y: number): ImageHit | null => {
    const point = fitOf(img, entry).toImage(x, y);
    const k = point && charAt(entry.text, point.x, point.y);
    if (point === null || k === null) return null;
    const token = tokenAt(entry.index, entry.text.chars[k]!.start);
    if (token === null) return null;
    return {
      token,
      analysis: entry.analysis,
      rects: () => {
        if (!img.isConnected) return [];
        const fit = fitOf(img, entry);
        return boxesFor(entry.text, token.start, token.end).map((box) => fit.toViewport(box));
      },
    };
  };

  return {
    async hitAt(x, y, { wait }) {
      if (!isEnabled()) return null;
      const img = imageAt(x, y);
      if (img === null) return null;
      const url = imageUrl(img);
      if (!wait) {
        const entry = store.peek(url);
        return entry ? hitIn(img, entry, x, y) : null;
      }
      // 사용자가 가리킨 이미지는 미리 읽기보다 먼저 읽는다
      const entry = await store.get(url, { urgent: true });
      return entry ? hitIn(img, entry, x, y) : null;
    },
    japaneseAt(x, y) {
      if (!isEnabled()) return false;
      const img = imageAt(x, y);
      const entry = img && store.peek(imageUrl(img));
      return Boolean(img && entry && hitIn(img, entry, x, y));
    },
  };
}

export interface WatchImagesOptions {
  doc: Document;
  store: ImageTextStore;
  signal: AbortSignal;
  isEnabled(): boolean;
  /** 화면에서 이만큼 떨어진 이미지부터 미리 읽는다 */
  rootMargin?: string;
}

/**
 * 화면 근처에 들어오는 이미지를 미리 읽어 둔다 (Mac처럼 여유 있는 기기). 나중에 생기거나 늦게
 * 받는 이미지도 따라간다
 */
export function watchImages({
  doc,
  store,
  signal,
  isEnabled,
  rootMargin = '400px',
}: WatchImagesOptions): void {
  if (signal.aborted || typeof IntersectionObserver === 'undefined') return;
  // 다 받기를 기다리는 이미지 (화면을 들락거려도 load 리스너는 하나만)
  const loading = new WeakSet<HTMLImageElement>();
  const near = new WeakSet<HTMLImageElement>();
  const read = (img: HTMLImageElement): void => {
    if (!isEnabled() || !near.has(img)) return;
    if (img.complete) {
      if (isReadableImage(img)) void store.get(imageUrl(img));
      return;
    }
    if (loading.has(img)) return;
    loading.add(img);
    img.addEventListener(
      'load',
      () => {
        loading.delete(img);
        read(img);
      },
      { once: true, signal },
    );
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!(entry.target instanceof HTMLImageElement)) continue;
        if (entry.isIntersecting) {
          near.add(entry.target);
          read(entry.target);
        } else {
          // 화면에서 멀어지면 아직 시작하지 않은 읽기를 거둔다
          near.delete(entry.target);
          store.cancel(imageUrl(entry.target));
        }
      }
    },
    { rootMargin },
  );
  const imagesIn = (node: Node): HTMLImageElement[] => {
    if (node instanceof HTMLImageElement) return [node];
    const parent = node as Partial<ParentNode>;
    return typeof parent.querySelectorAll === 'function' ? [...parent.querySelectorAll('img')] : [];
  };
  imagesIn(doc).forEach((img) => observer.observe(img));
  const mutations = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => imagesIn(node).forEach((img) => observer.observe(img)));
      record.removedNodes.forEach((node) =>
        imagesIn(node).forEach((img) => {
          observer.unobserve(img);
          near.delete(img);
          store.cancel(imageUrl(img));
        }),
      );
    }
  });
  mutations.observe(doc.documentElement, { childList: true, subtree: true });
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      mutations.disconnect();
    },
    { once: true },
  );
}
