import { describe, expect, it } from 'vitest';
import urlCasesJson from '../../../../packages/contracts/fixtures/article-urls.json?raw';
import articleHtml from './__fixtures__/nhk-easy-article.html?raw';
import gateHtml from './__fixtures__/nhk-easy-gate.html?raw';
import { adapterFor } from './index';
import { nhkEasy } from './nhk-easy';

const ARTICLE_URL = 'https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html';

// 워커 요청 검증과 같은 케이스 (services/worker/tests/analysis/test_service.py도 읽는다)
const URL_CASES = (
  JSON.parse(urlCasesJson) as Record<
    string,
    { accept: { url: string; id: string }[]; reject: string[] }
  >
)['nhk-easy']!;

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('nhkEasy.articleId', () => {
  it.each(URL_CASES.accept)('accepts $url', ({ url, id }) => {
    expect(nhkEasy.articleId(new URL(url))).toBe(id);
  });

  it.each(URL_CASES.reject)('rejects %s', (url) => {
    expect(nhkEasy.articleId(new URL(url))).toBeNull();
  });

  it('ignores query strings, fragments and the default port', () => {
    expect(nhkEasy.articleId(new URL(`${ARTICLE_URL}?utm=x#top`))).toBe('20990101de00001');
    expect(
      nhkEasy.articleId(new URL(ARTICLE_URL.replace('news.web.nhk', 'news.web.nhk:443'))),
    ).toBe('20990101de00001');
  });
});

describe('nhkEasy.findArticle', () => {
  it('returns the title and body blocks of a rendered article', () => {
    const doc = parse(articleHtml);

    const target = nhkEasy.findArticle(doc, new URL(`${ARTICLE_URL}?utm=x#top`));

    expect(target).not.toBeNull();
    expect(target?.source).toBe('nhk-easy');
    expect(target?.externalId).toBe('20990101de00001');
    expect(target?.url).toBe(ARTICLE_URL);
    expect(target?.blocks.map((block) => block.className)).toEqual([
      'article-title',
      'article-body',
    ]);
  });

  it('sends the same URL the worker accepts for every accepted case', () => {
    const doc = parse(articleHtml);

    for (const { url, id } of URL_CASES.accept) {
      expect(nhkEasy.findArticle(doc, new URL(`${url}#x`))).toMatchObject({ url, externalId: id });
    }
  });

  it('works without a title', () => {
    const doc = parse(articleHtml);
    doc.querySelector('h1.article-title')?.remove();

    expect(nhkEasy.findArticle(doc, new URL(ARTICLE_URL))?.blocks).toHaveLength(1);
  });

  it('returns null on the consent gate', () => {
    expect(nhkEasy.findArticle(parse(gateHtml), new URL(ARTICLE_URL))).toBeNull();
  });

  it('returns null while the body root is still empty', () => {
    const doc = parse(articleHtml);
    doc.querySelector('#js-article-body')!.innerHTML = '\n  <p> </p>\n';

    expect(nhkEasy.findArticle(doc, new URL(ARTICLE_URL))).toBeNull();
  });

  it('returns null while the body root holds only furigana or hidden text', () => {
    const doc = parse(articleHtml);
    doc.querySelector('#js-article-body')!.innerHTML =
      '<p><ruby><rt>よみ</rt></ruby><span hidden>隠す</span></p>';

    expect(nhkEasy.findArticle(doc, new URL(ARTICLE_URL))).toBeNull();
  });

  it('returns null for pages that are not articles', () => {
    expect(
      nhkEasy.findArticle(parse(articleHtml), new URL('https://news.web.nhk/news/easy/')),
    ).toBeNull();
  });
});

describe('adapterFor', () => {
  it('picks the NHK Easy adapter for its article pages', () => {
    expect(adapterFor(new URL(ARTICLE_URL))).toBe(nhkEasy);
  });

  it('returns null for other pages', () => {
    expect(adapterFor(new URL('https://example.com/news/easy/a/a.html'))).toBeNull();
  });
});

describe('nhkEasy.watchNativeFurigana', () => {
  it('reports when the page own ruby toggle hides or shows furigana', async () => {
    const doc = parse(articleHtml);
    const wrapper = doc.getElementById('easy-wrapper')!;
    const seen: boolean[] = [];
    const stop = nhkEasy.watchNativeFurigana(doc, (shown) => seen.push(shown));

    wrapper.classList.add('is-no-ruby');
    await Promise.resolve();
    wrapper.classList.add('other');
    await Promise.resolve();
    wrapper.classList.remove('is-no-ruby');
    await Promise.resolve();
    stop();
    wrapper.classList.add('is-no-ruby');
    await Promise.resolve();

    expect(seen).toEqual([false, true]);
  });

  it('does nothing on pages without the wrapper', () => {
    const stop = nhkEasy.watchNativeFurigana(parse(gateHtml), () => {
      throw new Error('should not be called');
    });

    expect(stop).toBeTypeOf('function');
    stop();
  });
});
