import { adapterFor } from '../adapters';
import { waitForArticle } from '../adapters/wait';
import { type LocalAnalysisOptions, startLocalAnalysis } from '../analysis/local-session';
import { createOverlay, toolbarStatus } from '../analysis/overlay';
import { type AnalysisSession, startAnalysisSession } from '../analysis/session';
import { ANALYSIS_SOURCE, CREDITS_URL } from '../config';
import { startFuriganaControls } from '../furigana/controller';
import { createHeadlessToolbar } from '../furigana/headless-toolbar';
import { loadFuriganaMode } from '../furigana/settings';
import { buildTextMap } from '../text/text-map';

// WXT는 컨텍스트를 확인할 때만 확장 업데이트·비활성화를 알아채고 ctx.signal을 중단한다.
// ctx.setInterval은 매번 확인하므로 이것으로 주기적으로 확인하게 한다
const CONTEXT_CHECK_MS = 5_000;

// 매체 어댑터로 기사를 찾고, 후리가나를 적용한 뒤 분석을 요청해 팝업·번역을 붙인다
export default defineContentScript({
  matches: ['https://news.web.nhk/news/easy/*'],
  async main(ctx) {
    const url = new URL(location.href);
    const adapter = adapterFor(url);
    if (adapter === null) return;
    ctx.setInterval(() => {}, CONTEXT_CHECK_MS);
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
