import type { Analysis, Token } from '@yomuko/contracts';
import analysisJson from '../adapters/__fixtures__/nhk-easy-analysis.json';
import articleHtml from '../adapters/__fixtures__/nhk-easy-article.html?raw';
import { nhkEasy } from '../adapters/nhk-easy';
import { type TextMap, buildTextMap } from '../text/text-map';

const ARTICLE_URL = new URL(
  'https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html',
);

export const fixtureAnalysis = analysisJson.analysis as unknown as Analysis;

const REGENERATE = '`pnpm fixtures:extension`으로 분석 픽스처를 다시 만드세요';

/** 픽스처 기사를 현재 document에 그리고 텍스트 맵을 만든다 (분석 픽스처와 같은 본문인지 확인) */
export function renderFixture(): TextMap {
  const parsed = new DOMParser().parseFromString(articleHtml, 'text/html');
  document.body.replaceWith(document.importNode(parsed.body, true));
  const target = nhkEasy.findArticle(document, ARTICLE_URL);
  if (target === null) throw new Error('fixture has no article');
  const map = buildTextMap(target.blocks);
  if (map.text !== analysisJson.text) {
    throw new Error(`분석 픽스처의 본문이 텍스트 맵과 다릅니다. ${REGENERATE}\n${map.text}`);
  }
  const broken = fixtureAnalysis.tokens.find((t) => map.text.slice(t.start, t.end) !== t.surface);
  if (broken) throw new Error(`토큰 ${broken.i}의 오프셋이 본문과 맞지 않습니다. ${REGENERATE}`);
  return map;
}

export function rect(left: number, top: number, width: number, height: number): DOMRect {
  return DOMRect.fromRect({ x: left, y: top, width, height });
}

/** 테스트용 단어 토큰 */
export function word(i: number, start: number, surface: string): Token {
  return {
    i,
    start,
    end: start + surface.length,
    surface,
    lemma: surface,
    reading: surface,
    pos: ['名詞'],
    dictIds: [],
    hanja: [],
    parts: [],
  };
}
