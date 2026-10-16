import { buildTextMap } from '../text/text-map';
import type { ArticleTarget, SourceAdapter } from './types';

// 워커의 nhk-easy URL 형식과 같다(services/worker/.../analysis/service.py `_ARTICLE_URLS`).
// 두 규칙이 같은지는 packages/contracts/fixtures/article-urls.json을 양쪽 테스트가 읽어 확인한다
// 기사는 폴더 이름과 파일 이름이 같다({id}/{id}.html). 특집(article/disaster_typhoon.html 등)은 아니다
const ARTICLE_PATH = /^\/news\/easy\/([A-Za-z0-9_-]{1,64})\/\1\.html$/;
const ORIGIN = 'https://news.web.nhk';

const TITLE = 'article.easy-article h1.article-title';
// 게이트 화면에는 본문 루트가 없다
const BODY = '#js-article-body.article-body';

function articleId(url: URL): string | null {
  // origin 비교로 http, 다른 호스트, 포트를 거른다. userinfo는 origin에 드러나지 않아 따로 본다
  if (url.origin !== ORIGIN || url.username || url.password) return null;
  return ARTICLE_PATH.exec(url.pathname)?.[1] ?? null;
}

function findArticle(doc: Document, url: URL): ArticleTarget | null {
  const externalId = articleId(url);
  const body = doc.querySelector(BODY);
  // 본문 루트만 먼저 생기고 내용이 나중에 채워지면 빈 본문을 분석하게 되므로, 실제로 보낼
  // 텍스트(후리가나·숨김 요소 제외)가 있어야 기사로 본다
  if (externalId === null || body === null || buildTextMap([body]).text === '') return null;
  const title = doc.querySelector(TITLE);
  return {
    source: nhkEasy.source,
    externalId,
    url: `${ORIGIN}${url.pathname}`,
    blocks: title ? [title, body] : [body],
  };
}

// NHK 자체 후리가나 토글: a.js-toggle-ruby가 #easy-wrapper에 is-no-ruby를 붙였다 뗀다
const WRAPPER_ID = 'easy-wrapper';
const NO_RUBY = 'is-no-ruby';

function watchNativeFurigana(doc: Document, onChange: (shown: boolean) => void): () => void {
  const wrapper = doc.getElementById(WRAPPER_ID);
  if (wrapper === null) return () => {};
  let shown = !wrapper.classList.contains(NO_RUBY);
  const observer = new MutationObserver(() => {
    const now = !wrapper.classList.contains(NO_RUBY);
    if (now === shown) return;
    shown = now;
    onChange(now);
  });
  observer.observe(wrapper, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

export const nhkEasy = {
  source: 'nhk-easy',
  articleId,
  findArticle,
  watchNativeFurigana,
} as const satisfies SourceAdapter;
