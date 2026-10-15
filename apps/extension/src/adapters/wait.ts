import type { ArticleTarget, SourceAdapter } from './types';

export const ARTICLE_WAIT_MS = 10_000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1; // setTimeout 상한. 넘으면 바로 만료된다

export interface WaitOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * 기사 본문이 렌더될 때까지 기다린다. 기사 페이지가 아니거나, 게이트 화면에서 시간 안에 본문이
 * 나타나지 않거나, 중단되면 null. 게이트는 사용자가 직접 통과하며 확장은 누르지 않는다
 * (docs/tech_doc.md §2).
 */
export async function waitForArticle(
  adapter: SourceAdapter,
  doc: Document,
  url: URL,
  { timeoutMs = ARTICLE_WAIT_MS, signal }: WaitOptions = {},
): Promise<ArticleTarget | null> {
  if (!(timeoutMs > 0 && timeoutMs <= MAX_TIMEOUT_MS)) {
    throw new RangeError(`timeoutMs must be in (0, ${MAX_TIMEOUT_MS}]: ${timeoutMs}`);
  }
  if (signal?.aborted || adapter.articleId(url) === null) return null;
  const found = adapter.findArticle(doc, url);
  if (found !== null) return found;

  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const target = adapter.findArticle(doc, url);
      if (target !== null) finish(target);
    });
    // observe가 실패하면(문서 루트 없음) 타이머·리스너를 걸기 전에 예외로 끝난다
    observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true });
    const onAbort = (): void => finish(null);
    const timer = setTimeout(onAbort, timeoutMs);
    signal?.addEventListener('abort', onAbort);

    function finish(target: ArticleTarget | null): void {
      observer.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(target);
    }
  });
}
