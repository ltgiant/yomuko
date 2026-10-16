import type { FuriganaToolbar, ToolbarOptions, ToolbarToggle } from './toolbar';

/**
 * 페이지에 아무것도 띄우지 않는 툴바. 후리가나 모드·사전 켜기는 설정 화면(확장 팝업)에서 바꾸고
 * storage로 페이지에 전해진다. 키보드 단축키는 각 기능이 그대로 받는다.
 */
export function createHeadlessToolbar(doc: Document, _options: ToolbarOptions): FuriganaToolbar {
  const host = doc.createElement('yomuko-toolbar');
  const root = host.attachShadow({ mode: 'closed' });
  let lastError: string | null = null;
  const toggle: ToolbarToggle = { setPressed() {}, setBusy() {}, remove() {} };
  return {
    host,
    root,
    setMode() {},
    addToggle: () => toggle,
    setStatus(status) {
      // 보여줄 곳이 없으니 오류만 한 번씩 남긴다 (문제 보고용)
      const error = status?.state === 'error' ? `${status.message} (${status.code ?? '-'})` : null;
      if (error !== null && error !== lastError) console.warn(`[YomuKo] ${error}`);
      lastError = error;
    },
    announce() {},
    destroy() {},
  };
}
