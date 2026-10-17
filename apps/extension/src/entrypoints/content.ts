import { adapterFor } from '../adapters';
import { waitForArticle } from '../adapters/wait';
import { type LocalAnalysisOptions, startLocalAnalysis } from '../analysis/local-session';
import { createOverlay, toolbarStatus } from '../analysis/overlay';
import { type AnalysisSession, type Messenger, startAnalysisSession } from '../analysis/session';
import { ANALYSIS_SOURCE, CREDITS_URL } from '../config';
import { startFuriganaControls } from '../furigana/controller';
import { createHeadlessToolbar } from '../furigana/headless-toolbar';
import { loadFuriganaMode } from '../furigana/settings';
import { createImageLookup, watchImages } from '../image-text/image-lookup';
import { imageOcr, isAppFailure } from '../image-text/ocr-client';
import { loadImageTextEnabled, watchImageTextEnabled } from '../image-text/settings';
import { createImageTextStore } from '../image-text/store';
import { localAnalyzer } from '../page/local-analyzer';
import { startPageLookup } from '../page/page-lookup';
import { loadDictionaryEnabled, watchDictionaryEnabled } from '../popup/settings';
import { buildTextMap } from '../text/text-map';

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

/** 기사가 아닌 페이지: 탭하거나 가리킨 문단만 그때 로컬 사전으로 분석한다 (task L6) */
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

// 매체 어댑터가 있는 기사는 후리가나·기사 분석·팝업을 붙이고, 다른 페이지는 탭한 문단만 찾아 준다
export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  async main(ctx) {
    const url = new URL(location.href);
    const adapter = adapterFor(url);
    ctx.setInterval(() => {}, CONTEXT_CHECK_MS);
    if (adapter === null) {
      // 페이지 단위 조회는 로컬 사전으로만 한다 (본문을 서버로 보내지 않는다)
      if (ANALYSIS_SOURCE === 'local') await startAnyPage(ctx.signal);
      return;
    }
    const initialMode = loadFuriganaMode(); // 기사를 기다리는 동안 미리 읽는다
    initialMode.catch(() => {}); // 실패는 컨트롤러가 처리한다
    const article = await waitForArticle(adapter, document, url, { signal: ctx.signal });
    if (article === null) return;
    const map = buildTextMap(article.blocks);
    const controls = await startFuriganaControls({
      doc: document,
      adapter,
      signal: ctx.signal,
      initialMode,
      // 페이지에는 툴바를 띄우지 않는다. 설정은 확장 팝업(설정 화면)에서 바꾼다
      createToolbar: createHeadlessToolbar,
    });
    if (controls === null) return;

    let session: AnalysisSession | null = null;
    const retry = (): void => session?.retry();
    const overlay = createOverlay({
      doc: document,
      map,
      signal: ctx.signal,
      toolbar: controls.toolbar,
      // 설치형 확장은 정보 화면(팝업 페이지)에 출처를 밝힌다. 웹 앱 분석일 때만 카드마다 링크
      creditsUrl: ANALYSIS_SOURCE === 'server' ? CREDITS_URL : null,
      retry,
      // 로컬 분석에는 문장 번역(LLM)이 없다 (ADR-9)
      translation: ANALYSIS_SOURCE === 'server',
    });
    const sessionOptions: LocalAnalysisOptions = {
      text: map.text,
      signal: ctx.signal,
      send: (message) => browser.runtime.sendMessage(message),
      onAnalysis: (analysis) => overlay.onAnalysis(analysis),
      onStatus: (status) => controls.toolbar.setStatus(toolbarStatus(status, retry)),
    };
    // 기본은 본문을 서버로 보내지 않는 로컬 분석 (ADR-9)
    session =
      ANALYSIS_SOURCE === 'local'
        ? startLocalAnalysis(sessionOptions)
        : startAnalysisSession({ ...sessionOptions, target: article });
  },
});
