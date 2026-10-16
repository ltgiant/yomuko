import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { applyShadowStyles } from '../ui/shadow-style';
import { FURIGANA_MODES, type FuriganaMode } from './mode';

const LABELS: Record<FuriganaMode, string> = {
  always: '항상',
  hover: '올릴 때',
  never: '숨김',
};

const CSS = `
:host { all: initial; position: fixed; right: 16px;
  bottom: calc(16px + env(safe-area-inset-bottom, 0px)); z-index: 2147483646; }
div { display: flex; gap: 2px; padding: 3px; border-radius: 8px; background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3); font: 12px/1.4 system-ui, sans-serif; }
span.title { align-self: center; padding: 0 6px; color: #555; }
button { border: 1px solid transparent; border-radius: 6px; padding: 4px 8px;
  background: transparent; color: #333; font: inherit; cursor: pointer; }
button[aria-pressed='true'] { background: #1a73e8; color: #fff; }
.separator { width: 1px; margin: 2px 4px; background: #ddd; }
button[aria-busy='true']::after { content: ''; display: inline-block; width: 8px; height: 8px;
  margin-left: 4px; border: 2px solid currentColor; border-right-color: transparent;
  border-radius: 50%; vertical-align: -1px; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  button[aria-busy='true']::after { animation: none; border-right-color: currentColor; opacity: 0.5; }
}
.analysis { align-self: center; padding: 0 6px; color: #555; }
.analysis[data-state='error'] { color: #b3261e; }
.analysis button { margin-left: 4px; text-decoration: underline; }
.analysis .code { margin-left: 4px; opacity: 0.7; font-size: 10px; }
button:focus-visible { outline: 2px solid #1a73e8; outline-offset: 1px; }
.status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
@media (prefers-color-scheme: dark) {
  div { background: #2b2b2b; } span.title { color: #bbb; } button { color: #eee; }
}
@media (forced-colors: active) { button[aria-pressed='true'] { border-color: Highlight; } }
@media print { :host { display: none !important; } }
`;

export interface ToolbarToggleOptions {
  label: string;
  title: string;
  shortcut: string;
  pressed: boolean;
  onToggle(pressed: boolean): void;
}

export interface ToolbarToggle {
  setPressed(pressed: boolean): void;
  /** 준비 중(번역 생성 등)이면 aria-busy와 스피너로 표시한다 */
  setBusy(busy: boolean): void;
  remove(): void;
}

/** 툴바에 보이는 기사 분석 상태 (F2 예외 흐름: 실패하면 오류와 재시도) */
export type ToolbarStatus =
  | { state: 'loading' }
  | { state: 'error'; message: string; code?: string; onRetry?: () => void };

/**
 * 화면 오른쪽 아래 툴바. 후리가나 컨트롤러가 만들고, 다른 기능(사전 모드 등)은 addToggle로
 * 켜고 끄는 버튼을 덧붙인다.
 */
export interface FuriganaToolbar {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  setMode(mode: FuriganaMode): void;
  addToggle(options: ToolbarToggleOptions): ToolbarToggle;
  /** 분석 상태를 보이거나(null이면) 숨긴다 */
  setStatus(status: ToolbarStatus | null): void;
  /** 스크린리더에 알린다 (툴바의 상시 live region) */
  announce(message: string): void;
  destroy(): void;
}

export interface ToolbarOptions {
  mode: FuriganaMode;
  onSelect(mode: FuriganaMode): void;
}

/** 화면 오른쪽 아래의 후리가나 모드 버튼. 페이지 CSS와 섞이지 않게 Shadow DOM 안에 그린다 */
export function createFuriganaToolbar(
  doc: Document,
  { mode, onSelect }: ToolbarOptions,
): FuriganaToolbar {
  const host = doc.createElement('yomuko-toolbar');
  host.setAttribute(OVERLAY_ATTRIBUTE, '');
  // 페이지의 `body > *` 같은 규칙에 밀리지 않도록 핵심 배치는 인라인 !important로도 준다
  for (const [name, value] of [
    ['position', 'fixed'],
    ['z-index', '2147483646'],
    ['display', 'block'],
  ]) {
    host.style.setProperty(name!, value!, 'important');
  }
  const root = host.attachShadow({ mode: 'closed' });
  const group = doc.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', '후리가나');
  group.lang = 'ko'; // 페이지가 lang="ja"라 한국어 라벨이 일본어 음성으로 읽히지 않게
  const title = doc.createElement('span');
  title.className = 'title';
  title.textContent = 'ふりがな';
  title.lang = 'ja';
  title.setAttribute('aria-hidden', 'true');
  group.append(title);
  const buttons = FURIGANA_MODES.map((value) => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.dataset.mode = value;
    button.textContent = LABELS[value];
    button.title = `후리가나 ${LABELS[value]} (f 키로 바꾸기)`;
    button.setAttribute('aria-keyshortcuts', 'f');
    button.addEventListener('click', () => onSelect(value));
    group.append(button);
    return button;
  });
  const analysis = doc.createElement('span');
  analysis.className = 'analysis';
  analysis.hidden = true;
  group.prepend(analysis);
  const status = doc.createElement('span');
  status.className = 'status';
  status.setAttribute('role', 'status');
  group.append(status);
  applyShadowStyles(root, CSS);
  root.append(group);
  // body에 transform이 있으면 fixed가 깨지고, 프레임워크가 body를 갈아끼울 수도 있다
  doc.documentElement.append(host);

  let current: FuriganaMode | null = null;
  const setMode = (next: FuriganaMode): void => {
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === next));
    }
    // 처음 그릴 때는 읽어 주지 않고, 바뀔 때만 스크린리더에 알린다
    if (current !== null && current !== next) status.textContent = `후리가나: ${LABELS[next]}`;
    current = next;
  };
  setMode(mode);

  const addToggle = ({ label, title, shortcut, pressed, onToggle }: ToolbarToggleOptions) => {
    const separator = doc.createElement('span');
    separator.className = 'separator';
    separator.setAttribute('aria-hidden', 'true');
    const button = doc.createElement('button');
    button.type = 'button';
    button.dataset.toggle = label;
    button.textContent = label;
    button.title = title;
    button.setAttribute('aria-keyshortcuts', shortcut);
    let state = pressed;
    const render = () => button.setAttribute('aria-pressed', String(state));
    button.addEventListener('click', () => onToggle(!state));
    render();
    status.before(separator, button);
    return {
      setPressed(next: boolean) {
        if (next !== state) status.textContent = `${label}: ${next ? '켬' : '끔'}`;
        state = next;
        render();
      },
      setBusy(busy: boolean) {
        // 폴링마다 불려도 바뀔 때만 건드린다 (포커스된 버튼의 이름이 흔들리지 않게)
        if (busy === button.hasAttribute('aria-busy')) return;
        if (busy) button.setAttribute('aria-busy', 'true');
        else button.removeAttribute('aria-busy');
      },
      remove() {
        separator.remove();
        button.remove();
      },
    };
  };
  const setStatus = (next: ToolbarStatus | null): void => {
    analysis.replaceChildren();
    analysis.hidden = next === null;
    analysis.removeAttribute('aria-busy');
    analysis.removeAttribute('title');
    if (next === null) return;
    analysis.dataset.state = next.state;
    if (next.state === 'loading') {
      analysis.textContent = '분석 중…';
      analysis.setAttribute('aria-busy', 'true');
      return;
    }
    analysis.textContent = `⚠ ${next.message}`;
    if (next.code) {
      // 문제를 알려 줄 때 원인을 바로 알 수 있도록 오류 코드를 작게 보인다
      const code = doc.createElement('small');
      code.className = 'code';
      code.textContent = `(${next.code})`;
      analysis.append(code);
      analysis.title = `오류 코드: ${next.code}`;
    }
    status.textContent = next.message;
    if (next.onRetry) {
      const retry = doc.createElement('button');
      retry.type = 'button';
      retry.textContent = '재시도';
      retry.addEventListener('click', next.onRetry);
      analysis.append(retry);
    }
  };
  const announce = (message: string): void => {
    status.textContent = message;
  };
  return { host, root, setMode, addToggle, setStatus, announce, destroy: () => host.remove() };
}
