import type { Sentence } from '@yomuko/contracts';
import { BLOCKS, OVERLAY_ATTRIBUTE, type TextMap, toDomPosition } from '../text/text-map';
import { applyShadowStyles } from '../ui/shadow-style';

/** 번역 블록·안내의 OVERLAY_ATTRIBUTE 값 (텍스트 맵에서 빠지고, 단어 hover는 지운다) */
export const TRANSLATION_UI = 'translation';

const BLOCK_SELECTOR = [...BLOCKS].join(',');

export interface SentenceGroup {
  /** 번역 블록을 뒤에 붙일 원문 블록 (문단·제목 등) */
  readonly element: Element;
  readonly sentences: readonly Sentence[];
}

/**
 * 문장을 시작 위치가 든 블록(문단·제목)마다 묶는다. 기사 블록 밖으로 나가지 않고, 같은 블록에
 * 떨어져 있는 문장도 한 묶음으로 모은다(첫 문장 순서). 워커는 줄바꿈에서 문장을 나누므로 한 문장이
 * 두 블록에 걸치지 않는다.
 */
export function groupSentencesByBlock(
  map: TextMap,
  sentences: readonly Sentence[],
): SentenceGroup[] {
  const groups = new Map<Element, Sentence[]>();
  for (const sentence of sentences) {
    const node = toDomPosition(map, sentence.start)?.node;
    if (!node) continue;
    const root = map.roots.find((candidate) => candidate.contains(node));
    if (!root) continue;
    const closest = node.parentElement?.closest(BLOCK_SELECTOR);
    const element = closest && root.contains(closest) ? closest : root;
    const group = groups.get(element);
    if (group) group.push(sentence);
    else groups.set(element, [sentence]);
  }
  return [...groups].map(([element, grouped]) => ({ element, sentences: grouped }));
}

const CSS = `
:host { all: initial; visibility: inherit; display: block; margin: 4px 0 12px; }
.block { box-sizing: border-box; padding: 6px 10px; border-left: 3px solid #9fb4d6;
  border-radius: 4px; background: #f3f4f6; color: #333; font: 14px/1.6 system-ui, sans-serif;
  overflow-wrap: anywhere; }
button { all: unset; box-sizing: border-box; min-height: 24px; padding: 2px 0; cursor: pointer;
  color: #1a4fb8; font-size: 12px; }
button:focus-visible { outline: 2px solid #1a73e8; outline-offset: 2px; }
button[disabled] { cursor: default; opacity: 0.6; }
.arrow { margin-left: 4px; }
.body { margin: 4px 0 0; }
.sentence { margin: 0; padding: 1px 2px; border-radius: 3px; }
.sentence:hover { background: rgba(26, 115, 232, 0.14); }
.message { margin-right: 8px; }
@media (prefers-color-scheme: dark) {
  .block { border-left-color: #4a5f86; background: #2b2b2b; color: #ddd; }
  button { color: #a8c4ff; }
  .sentence:hover { background: rgba(168, 196, 255, 0.18); }
}
@media (forced-colors: active) {
  .block { border: 1px solid CanvasText; }
  button { text-decoration: underline; }
  .sentence:hover { outline: 1px solid Highlight; }
}
@media print { :host { display: none !important; } }
`;

export interface TranslationBlock {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  isExpanded(): boolean;
  setExpanded(expanded: boolean): void;
}

export interface TranslationBlockOptions {
  sentences: readonly Sentence[];
  translations: ReadonlyMap<number, string>;
  /** 번역 문장에 포인터가 올라가면 그 문장 번호, 벗어나면 null */
  onHoverSentence(s: number | null): void;
  /** 블록마다 다른 이름 (예: "문단 3 번역") */
  label: string;
  shadowMode?: ShadowRootMode;
}

function shadowHost(doc: Document, tag: string, mode: ShadowRootMode) {
  const host = doc.createElement(tag);
  host.setAttribute(OVERLAY_ATTRIBUTE, TRANSLATION_UI);
  // 페이지의 바깥 규칙(`p + *` 등)에 밀리지 않도록 배치는 인라인 !important로도 준다
  host.style.setProperty('display', 'block', 'important');
  const root = host.attachShadow({ mode });
  applyShadowStyles(root, CSS);
  return { host, root };
}

/** 문단 아래에 넣는 번역 블록 (F3). 기본은 접혀 있고 버튼으로 펼친다 */
export function createTranslationBlock(
  doc: Document,
  { sentences, translations, onHoverSentence, label, shadowMode = 'closed' }: TranslationBlockOptions,
): TranslationBlock {
  const { host, root } = shadowHost(doc, 'yomuko-translation', shadowMode);
  const block = doc.createElement('div');
  block.className = 'block';
  block.lang = 'ko';
  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.setAttribute('aria-label', label);
  const arrow = doc.createElement('span');
  arrow.className = 'arrow';
  arrow.setAttribute('aria-hidden', 'true');
  toggle.append('번역', arrow);
  const body = doc.createElement('div');
  body.className = 'body';
  for (const sentence of sentences) {
    const text = translations.get(sentence.s)?.trim();
    if (!text) continue;
    const line = doc.createElement('p');
    line.className = 'sentence';
    line.lang = 'ko';
    line.textContent = text; // LLM 출력이므로 텍스트로만 넣는다
    line.addEventListener('pointerenter', () => onHoverSentence(sentence.s));
    line.addEventListener('pointerleave', () => onHoverSentence(null));
    body.append(line);
  }
  const setExpanded = (expanded: boolean): void => {
    // 라벨은 그대로 두고 상태는 aria-expanded로만 알린다
    toggle.setAttribute('aria-expanded', String(expanded));
    arrow.textContent = expanded ? '▾' : '▸';
    body.hidden = !expanded;
  };
  toggle.addEventListener('click', () => setExpanded(body.hidden));
  setExpanded(false);
  block.append(toggle, body);
  root.append(block);
  return { host, root, isExpanded: () => !body.hidden, setExpanded };
}

export interface TranslationNoticeOptions {
  message: string;
  onRetry?: () => void;
  shadowMode?: ShadowRootMode;
}

/** 번역을 보여줄 수 없을 때 한 번 띄우는 안내 (실패·로그인 필요). 알림은 툴바 live region이 한다 */
export function createTranslationNotice(
  doc: Document,
  { message, onRetry, shadowMode = 'closed' }: TranslationNoticeOptions,
): HTMLElement {
  const { host, root } = shadowHost(doc, 'yomuko-translation-notice', shadowMode);
  const block = doc.createElement('div');
  block.className = 'block';
  block.lang = 'ko';
  const text = doc.createElement('span');
  text.className = 'message';
  text.textContent = message;
  block.append(text);
  if (onRetry) {
    const retry = doc.createElement('button');
    retry.type = 'button';
    retry.textContent = '재시도';
    retry.addEventListener('click', () => {
      retry.disabled = true; // 연타해도 한 번만 다시 요청한다
      onRetry();
    });
    block.append(retry);
  }
  root.append(block);
  return host;
}
