import { adapterFor } from '../adapters';
import { waitForArticle } from '../adapters/wait';
import { startFuriganaControls } from '../furigana/controller';
import { loadFuriganaMode } from '../furigana/settings';

// WXT는 컨텍스트를 확인할 때만 확장 업데이트·비활성화를 알아채고 ctx.signal을 중단한다.
// ctx.setInterval은 매번 확인하므로 이것으로 주기적으로 확인하게 한다
const CONTEXT_CHECK_MS = 5_000;

// 매체 어댑터로 기사를 찾은 뒤 오버레이를 붙인다. 팝업·번역·분석 요청은 3.5~3.7에서 붙인다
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
    await startFuriganaControls({ doc: document, adapter, signal: ctx.signal, initialMode });
  },
});
