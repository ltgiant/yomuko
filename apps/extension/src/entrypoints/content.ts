import type { Messenger } from '../analysis/messenger';
import { ANALYSIS_SOURCE } from '../config';
import { startFuriganaMode } from '../furigana/controller';
import { createImageLookup, watchImages } from '../image-text/image-lookup';
import { imageOcr, isAppFailure } from '../image-text/ocr-client';
import { loadImageTextEnabled, watchImageTextEnabled } from '../image-text/settings';
import { createImageTextStore } from '../image-text/store';
import { localAnalyzer } from '../page/local-analyzer';
import { startPageLookup } from '../page/page-lookup';
import { loadDictionaryEnabled, watchDictionaryEnabled } from '../popup/settings';

// WXT는 컨텍스트를 확인할 때만 확장 업데이트·비활성화를 알아채고 ctx.signal을 중단한다.
// ctx.setInterval은 매번 확인하므로 이것으로 주기적으로 확인하게 한다
const CONTEXT_CHECK_MS = 5_000;
const SAFARI = import.meta.env.SAFARI;

/** iPhone·iPad: 미리 읽지 않고 누른 이미지만 읽는다 (배터리·메모리 한도가 빡빡하다) */
function isMobileSafari(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))
  );
}

/** 탭하거나 가리킨 문단만 그때 로컬 사전으로 분석한다 (task L6). 사이트별 처리는 없다 (ADR-10) */
async function startAnyPage(signal: AbortSignal): Promise<void> {
  const send: Messenger = (message) => browser.runtime.sendMessage(message);
  let enabled = await loadDictionaryEnabled().catch(() => true);
  let imageText = await loadImageTextEnabled().catch(() => true);
  const unwatch = [
    watchDictionaryEnabled((next) => (enabled = next)),
    watchImageTextEnabled((next) => (imageText = next)),
  ];
  signal.addEventListener('abort', () => unwatch.forEach((stop) => stop()), { once: true });

  const analyze = localAnalyzer(send);
  startPageLookup({
    doc: document,
    signal,
    analyze,
    isEnabled: () => enabled,
    images: SAFARI ? startImageText(send, analyze, signal, () => enabled && imageText) : undefined,
  });
}

/**
 * 이미지 속 글자: 앱의 Vision OCR로 읽고 같은 로컬 사전으로 분석한다. 네이티브 앱이 있는 Safari에서만
 * (다른 브라우저는 읽을 앱이 없다)
 */
function startImageText(
  send: Messenger,
  analyze: ReturnType<typeof localAnalyzer>,
  signal: AbortSignal,
  isEnabled: () => boolean,
) {
  const store = createImageTextStore({ ocr: imageOcr(send), analyze, isEnabled, signal, isAppFailure });
  // Mac처럼 여유 있는 기기는 화면 근처 이미지를 미리 읽어 마우스를 올리면 바로 보여 준다
  if (!isMobileSafari()) watchImages({ doc: document, store, signal, isEnabled });
  return createImageLookup({ doc: document, store, isEnabled });
}

// 모든 페이지에서 같은 일을 한다: 원문 ruby에 후리가나 모드를 적용하고, 가리키거나 탭한 문단의 단어를 찾아 준다
export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  async main(ctx) {
    ctx.setInterval(() => {}, CONTEXT_CHECK_MS);
    void startFuriganaMode({ doc: document, signal: ctx.signal });
    // 단어 조회는 로컬 사전으로만 한다 (본문을 서버로 보내지 않는다, ADR-9)
    if (ANALYSIS_SOURCE === 'local') await startAnyPage(ctx.signal);
  },
});
