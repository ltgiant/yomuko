// 테스트용 일본어 기사 (NHK Easy 기사 형식: 제목 + ruby가 든 본문). 분석 픽스처는
// `pnpm fixtures:extension`(services/worker/scripts/extension_fixture.py)이 이 본문으로 만든다
import articleHtml from './nhk-easy-article.html?raw';

export { articleHtml };

/** 픽스처 문서에서 텍스트 맵을 만들 문단들: 제목과 본문 */
export function articleBlocks(doc: Document): Element[] {
  const title = doc.querySelector('article.easy-article h1.article-title');
  const body = doc.querySelector('#js-article-body');
  if (body === null) throw new Error('fixture has no article body');
  return title ? [title, body] : [body];
}
