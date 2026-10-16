import './style.css';
import { createDictionary } from '../../dictionary/lookup';
import { createPackSource } from '../../dictionary/pack-source';
import type { SnapshotPayload } from '../../snapshot/text-layer';
import { createSnapshotViewer, isSnapshotPayload } from '../../snapshot/viewer';

// 스냅샷 화면 (앱의 WKWebView가 yomuko://app/snapshot.html로 연다). 사전 팩은 같은 번들에서 읽는다
declare global {
  interface Window {
    yomukoSnapshot?: { show(payload: unknown): Promise<boolean>; fail(message: unknown): void };
    webkit?: { messageHandlers?: Record<string, { postMessage(message: unknown): void }> };
  }
}

const RESIZE_DELAY_MS = 150;

const dictionary = createDictionary(
  createPackSource(undefined, { resolve: (path) => new URL(path, location.href).href }),
);
const viewer = createSnapshotViewer({
  doc: document,
  root: document.getElementById('snapshot')!,
  status: document.getElementById('status')!,
  dictionary,
  viewportWidth: () => document.documentElement.clientWidth,
});

let last: SnapshotPayload | null = null;
window.yomukoSnapshot = {
  async show(payload) {
    if (!isSnapshotPayload(payload)) return false;
    last = payload;
    await viewer.show(payload);
    return true;
  },
  fail(message) {
    last = null;
    viewer.fail(typeof message === 'string' ? message.slice(0, 200) : '이미지를 읽지 못했습니다');
  },
};

// 화면을 돌려 폭이 바뀌었을 때만 다시 그린다 (높이만 바뀌는 resize는 무시)
let renderedWidth = document.documentElement.clientWidth;
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const width = document.documentElement.clientWidth;
    if (width === renderedWidth || last === null) return;
    renderedWidth = width;
    void viewer.show(last);
  }, RESIZE_DELAY_MS);
});

window.webkit?.messageHandlers?.yomuko?.postMessage({ type: 'ready' });
