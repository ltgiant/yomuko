import { POPUP_UI } from '../hit-test/hover';
import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { applyShadowStyles } from '../ui/shadow-style';
import type { PopupModel } from './model';
import { GAP, type Size, placePopup } from './position';

const CSS = `
:host { all: initial; box-sizing: content-box; }
.card { box-sizing: border-box; width: max-content; min-width: 200px;
  max-width: min(360px, calc(100vw - 16px)); max-height: 60vh; overflow: auto;
  overflow-wrap: anywhere; padding: 10px 12px; border-radius: 10px; background: #fff; color: #222;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25); font: 14px/1.5 system-ui, sans-serif; }
header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
.word { font-size: 20px; font-weight: 600; }
.reading { color: #555; }
.hanja { margin-left: auto; padding: 0 6px; border-radius: 4px; background: #eef3fd; color: #1a4fb8; }
.hanja-detail, .meta, .parts, .empty, footer { margin: 4px 0 0; color: #666; font-size: 12px; }
.context { margin: 8px 0 0; padding: 6px 8px; border-radius: 6px; background: #fff8e1; }
.context .label, .parts .label { margin-right: 6px; color: #7a5f00; font-size: 12px; }
.context .note { display: block; color: #666; font-size: 12px; }
.entries { margin: 8px 0 0; padding: 0; list-style: none; }
.entry + .entry { margin-top: 6px; padding-top: 6px; border-top: 1px solid #eee; }
.headword { font-weight: 600; }
.entry-reading { margin-left: 4px; color: #555; }
.senses { margin: 2px 0 0; padding-left: 20px; }
.sense-pos { margin-right: 6px; color: #767676; font-size: 12px; }
.sense-text[lang='en'] { color: #555; font-style: italic; }
footer a { color: inherit; }
.card:focus-visible { outline: 2px solid #1a73e8; outline-offset: 2px; }
@media (prefers-color-scheme: dark) {
  .card { background: #262626; color: #eee; }
  .reading, .entry-reading, .hanja-detail, .meta, .parts, .empty, footer, .context .note,
  .sense-pos { color: #b0b0b0; }
  .sense-text[lang='en'] { color: #c8c8c8; }
  .hanja { background: #23314d; color: #a8c4ff; }
  .context { background: #3a3220; }
  .context .label, .parts .label { color: #e0c060; }
  .entry + .entry { border-top-color: #3a3a3a; }
}
@media (forced-colors: active) { .card { border: 1px solid CanvasText; } }
`;

export interface CardOptions {
  /**
   * 사전 출처 페이지. 웹으로 사전을 제공할 때는 사전을 보여주는 화면마다 출처를 밝힌다(EDRDG
   * 라이선스). 설치형 앱·확장은 정보 화면에 밝히므로 null이면 카드에 넣지 않는다
   */
  creditsUrl: string | null;
}

function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  content?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  // 모델에는 LLM 출력과 사전 문자열이 들어 있으므로 언제나 textContent로만 넣는다
  if (content !== undefined) node.textContent = content;
  return node;
}

/** 일본어 글자는 lang=ja로 표시해 일본어 글꼴·음성으로 나오게 한다 (카드는 lang=ko) */
function japanese(doc: Document, content: string, className?: string): HTMLSpanElement {
  const node = element(doc, 'span', className, content);
  node.lang = 'ja';
  return node;
}

function renderHeader(doc: Document, model: PopupModel): HTMLElement {
  const header = element(doc, 'header');
  header.append(japanese(doc, model.surface, 'word'));
  if (model.reading) header.append(japanese(doc, model.reading, 'reading'));
  if (model.hanja.length > 0) {
    header.append(element(doc, 'span', 'hanja', model.hanjaReading));
  }
  return header;
}

function renderHanjaDetail(doc: Document, model: PopupModel): HTMLElement {
  const detail = element(doc, 'p', 'hanja-detail');
  model.hanja.forEach((item, k) => {
    if (k > 0) detail.append(' · ');
    detail.append(japanese(doc, item.char), ` ${item.ko}`);
  });
  return detail;
}

function renderMeta(doc: Document, model: PopupModel): HTMLElement | null {
  if (!model.pos && !model.lemma) return null;
  const meta = element(doc, 'p', 'meta', model.pos);
  if (model.lemma) {
    meta.append(model.pos ? ' · 원형 ' : '원형 ', japanese(doc, model.lemma));
  }
  return meta;
}

function renderContext(doc: Document, model: PopupModel): HTMLElement | null {
  if (model.contextStatus === 'pending') return element(doc, 'p', 'context', '문맥 풀이 생성 중…');
  if (model.context === null) return null;
  const context = element(doc, 'p', 'context');
  context.append(
    element(doc, 'span', 'label', '문맥'),
    element(doc, 'span', 'meaning', model.context.meaning),
  );
  if (model.context.note) context.append(element(doc, 'span', 'note', model.context.note));
  return context;
}

function renderEntries(doc: Document, model: PopupModel): HTMLElement {
  const list = element(doc, 'ul', 'entries');
  for (const entry of model.entries) {
    const item = element(doc, 'li', 'entry');
    item.append(japanese(doc, entry.headword, 'headword'));
    if (entry.reading && entry.reading !== entry.headword) {
      item.append(japanese(doc, entry.reading, 'entry-reading'));
    }
    const senses = element(doc, 'ol', 'senses');
    for (const sense of entry.senses) {
      const line = element(doc, 'li');
      if (sense.pos) line.append(element(doc, 'span', 'sense-pos', sense.pos));
      const textNode = element(doc, 'span', 'sense-text', sense.text);
      textNode.lang = sense.lang;
      line.append(textNode);
      senses.append(line);
    }
    item.append(senses);
    list.append(item);
  }
  return list;
}

/** 팝업 카드 내용 (F2). 페이지 DOM이 아닌 팝업의 Shadow DOM 안에 넣는다 */
export function renderPopupCard(
  doc: Document,
  model: PopupModel,
  { creditsUrl }: CardOptions,
): HTMLElement {
  const card = element(doc, 'div', 'card');
  card.lang = 'ko';
  // 포커스를 옮기지 않는 떠 있는 카드라 dialog가 아닌 group으로 둔다. 길면 스크롤하므로 tabindex
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', `${model.surface} 사전`);
  card.tabIndex = 0;
  card.append(renderHeader(doc, model));
  if (model.hanja.length > 0) card.append(renderHanjaDetail(doc, model));
  const meta = renderMeta(doc, model);
  if (meta) card.append(meta);
  const context = renderContext(doc, model);
  if (context) card.append(context);
  if (model.entries.length > 0) card.append(renderEntries(doc, model));
  else if (model.context === null && model.contextStatus !== 'pending') {
    card.append(element(doc, 'p', 'empty', '뜻 없음'));
  }
  if (model.parts.length > 0) {
    const parts = element(doc, 'p', 'parts');
    const list = model.parts.map((part) => `${part.surface}(${part.reading})`).join(' + ');
    parts.append(element(doc, 'span', 'label', '구성'), japanese(doc, list));
    card.append(parts);
  }
  if (creditsUrl !== null) {
    // EDRDG 라이선스 조건: 웹 서버는 사전 뜻을 보여주는 화면마다 출처를 밝힌다
    const footer = element(doc, 'footer');
    const credits = element(doc, 'a', '', 'JMdict · EDRDG · CC BY-SA 4.0');
    credits.href = creditsUrl;
    credits.target = '_blank';
    credits.rel = 'noopener noreferrer';
    footer.append(credits);
    card.append(footer);
  }
  return card;
}

export interface Popup {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  /** 새 단어의 카드를 그리고 단어 옆에 붙인다 */
  show(model: PopupModel, anchor: DOMRectReadOnly): void;
  /** 열린 카드의 내용만 바꾼다 (위치와 스크롤 유지). 닫혀 있으면 무시한다 */
  update(model: PopupModel): void;
  /** 카드는 그대로 두고 위치만 옮긴다 (스크롤·리사이즈) */
  move(anchor: DOMRectReadOnly): void;
  hide(): void;
  isOpen(): boolean;
  destroy(): void;
}

export interface PopupOptions extends CardOptions {
  measureSize?: (card: HTMLElement) => Size;
  viewport?: () => Size;
}

// 페이지의 `*`·`body > *` 규칙이나 transform에 밀리지 않도록 호스트 배치는 인라인 !important로 준다
const HOST_STYLE: readonly [string, string][] = [
  ['position', 'fixed'],
  ['z-index', '2147483647'],
  ['margin', '0'],
  ['border', '0'],
  ['transform', 'none'],
  ['filter', 'none'],
  ['opacity', '1'],
  ['pointer-events', 'auto'],
  ['max-width', 'none'],
  ['width', 'auto'],
  ['height', 'auto'],
  ['right', 'auto'],
  ['bottom', 'auto'],
];

function defaultViewport(doc: Document): () => Size {
  return () => {
    // 쿼크 모드에서는 documentElement가 아닌 body가 뷰포트 크기를 준다
    const box = doc.compatMode === 'BackCompat' ? doc.body : doc.documentElement;
    return {
      width: box.clientWidth || (doc.defaultView?.innerWidth ?? 0),
      height: box.clientHeight || (doc.defaultView?.innerHeight ?? 0),
    };
  };
}

function checkedCreditsUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`credits URL must be http(s): ${value}`);
  }
  return url.href;
}

/** 단어 옆에 뜨는 사전 카드. 페이지 CSS와 섞이지 않게 닫힌 Shadow DOM에 그린다 */
export function createPopup(
  doc: Document,
  {
    creditsUrl,
    measureSize = (card) => card.getBoundingClientRect(),
    viewport = defaultViewport(doc),
  }: PopupOptions,
): Popup {
  const safeCreditsUrl = creditsUrl === null ? null : checkedCreditsUrl(creditsUrl);
  // Mac 스냅샷 창의 esc 처리(apps/macos/YomuKo/YomuKo/SnapshotWindowController.swift)가 이 태그와 hidden을 읽는다
  const host = doc.createElement('yomuko-popup');
  // 포인터가 팝업으로 옮겨 가는 동안 hover 추적이 단어를 유지하도록 표시한다
  host.setAttribute(OVERLAY_ATTRIBUTE, POPUP_UI);
  for (const [name, value] of HOST_STYLE) host.style.setProperty(name, value, 'important');
  const root = host.attachShadow({ mode: 'closed' });
  applyShadowStyles(root, CSS);
  doc.documentElement.append(host);

  let card: HTMLElement | null = null;
  const setVisible = (visible: boolean): void => {
    host.hidden = !visible;
    host.style.setProperty('display', visible ? 'block' : 'none', 'important');
  };
  const place = (anchor: DOMRectReadOnly): void => {
    if (card === null) return;
    const { left, top, side } = placePopup(anchor, measureSize(card), viewport());
    // 단어와 카드 사이 빈틈을 호스트의 투명 여백으로 덮는다
    host.style.setProperty('padding-top', side === 'below' ? `${GAP}px` : '0px', 'important');
    host.style.setProperty('padding-bottom', side === 'above' ? `${GAP}px` : '0px', 'important');
    host.style.setProperty('left', `${left}px`, 'important');
    host.style.setProperty('top', `${side === 'below' ? top - GAP : top}px`, 'important');
  };
  const replaceCard = (model: PopupModel): void => {
    const next = renderPopupCard(doc, model, { creditsUrl: safeCreditsUrl });
    if (card) card.replaceWith(next);
    else root.append(next);
    card = next;
  };
  setVisible(false);

  return {
    host,
    root,
    show(model, anchor) {
      replaceCard(model);
      // 크기를 재는 동안에는 보이지 않게 둔다
      host.style.setProperty('visibility', 'hidden', 'important');
      setVisible(true);
      place(anchor);
      host.style.setProperty('visibility', 'visible', 'important');
    },
    update(model) {
      if (host.hidden || card === null) return;
      const scrollTop = card.scrollTop;
      replaceCard(model);
      card.scrollTop = scrollTop;
    },
    move(anchor) {
      if (!host.hidden) place(anchor);
    },
    hide() {
      setVisible(false);
      card?.remove();
      card = null;
    },
    isOpen: () => !host.hidden,
    destroy: () => host.remove(),
  };
}
