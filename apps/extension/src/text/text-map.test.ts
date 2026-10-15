import { describe, expect, it } from 'vitest';
import articleHtml from '../adapters/__fixtures__/nhk-easy-article.html?raw';
import { nhkEasy } from '../adapters/nhk-easy';
import {
  OVERLAY_ATTRIBUTE,
  type TextMap,
  buildTextMap,
  isTextMapCurrent,
  toDomPosition,
  toTextOffset,
} from './text-map';

const ARTICLE_URL = new URL(
  'https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html',
);

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function blocksOf(html: string): Element[] {
  const doc = parse(`<!doctype html><body>${html}</body>`);
  return [...doc.body.children];
}

function textOf(html: string): string {
  return buildTextMap(blocksOf(html)).text;
}

function fixtureMap(): TextMap {
  const doc = parse(articleHtml);
  const target = nhkEasy.findArticle(doc, ARTICLE_URL);
  if (target === null) throw new Error('fixture has no article');
  return buildTextMap(target.blocks);
}

/** 모든 글자 위치를 DOM으로 보냈다가 되돌려 본다. DOM 위치가 없는 글자는 넣은 줄바꿈뿐이다 */
function expectRoundTrip(map: TextMap): void {
  for (let offset = 0; offset < map.text.length; offset += 1) {
    const start = toDomPosition(map, offset);
    if (start === null) {
      expect(map.text[offset]).toBe('\n');
      continue;
    }
    expect(toTextOffset(map, start!.node, start!.offset)).toBe(offset);
    const end = toDomPosition(map, offset + 1, 'end');
    expect(toTextOffset(map, end!.node, end!.offset)).toBe(offset + 1);
  }
}

describe('buildTextMap', () => {
  it('reads the NHK article without furigana, one line per block', () => {
    expect(fixtureMap().text).toBe(
      [
        '町の図書館で新しいサービスが始まる',
        '東京の町の図書館で、新しいサービスが始まりました。',
        '本を借りる人は、スマートフォンで予約することができます。',
        '図書館の山田花子さんは「たくさんの人に来てほしいです」と話しています。',
      ].join('\n'),
    );
  });

  it('keeps segments in text order without overlaps', () => {
    const { segments } = fixtureMap();

    for (let k = 1; k < segments.length; k += 1) {
      expect(segments[k]!.start).toBeGreaterThanOrEqual(segments[k - 1]!.end);
    }
  });

  it('turns br and nested blocks into single line breaks', () => {
    expect(
      textOf(
        '<div><br><p>一行目<br><br>二行目</p><div><div>三行目</div></div><p></p><p>四行目<br></p></div>',
      ),
    ).toBe('一行目\n二行目\n三行目\n四行目');
  });

  it('treats less common block elements as lines too', () => {
    expect(
      textOf(
        '<div><details><summary>概要</summary>中身</details><form><fieldset><legend>凡例</legend>' +
          '入力</fieldset></form><table><caption>表題</caption><tr><td>一</td><td>二</td></tr></table></div>',
      ),
    ).toBe('概要\n中身\n凡例\n入力\n表題\n一\n二');
  });

  it('keeps inline elements on the same line', () => {
    expect(textOf('<p>東京<span class="colorL">の</span><b>町</b></p>')).toBe('東京の町');
  });

  it('collapses layout whitespace inside a line like CSS white-space: normal', () => {
    expect(textOf('<p>東京の\n    <span>町</span>\n   図書館</p>')).toBe('東京の 町 図書館');
    expect(textOf('<p>東京 <b> 町</b>\t\t<i>\n</i>です</p>')).toBe('東京 町 です');
  });

  it('keeps whitespace inside pre', () => {
    expect(textOf('<pre>一行目\n  二行目</pre>')).toBe('一行目\n  二行目');
  });

  it('leaves no empty lines for whitespace-only pre blocks', () => {
    expect(textOf('<p>A</p><pre>   </pre>')).toBe('A');
    expect(textOf('<p>A</p><pre> </pre><p>B</p>')).toBe('A\nB');
  });

  it('skips furigana, controls, embedded content, comments, hidden parts and our overlay', () => {
    expect(
      textOf(
        `<p><ruby>漢<rtc>x</rtc>字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby><script>x()</script>` +
          `<style>p{}</style><span hidden>隠す</span><span style="display: none">消す</span>` +
          `<span ${OVERLAY_ATTRIBUTE}>번역</span><template>型</template><!-- 注 -->` +
          `<button>押す</button><select><option>選</option></select><textarea>入</textarea>` +
          `<video>動画</video><canvas>枠</canvas><svg><title>図</title></svg>です</p>`,
      ),
    ).toBe('漢字です');
  });

  it('skips a hidden root block entirely', () => {
    expect(textOf('<p hidden>隠す</p><p>見える</p>')).toBe('見える');
  });

  it('trims layout whitespace at line edges', () => {
    const map = buildTextMap(
      blocksOf('<h1>\n    <b>町</b>の 図書館\n  </h1>\n  <p>\u3000字下げ</p>'),
    );

    expect(map.text).toBe('町の 図書館\n字下げ');
    const last = map.segments.at(-1)!;
    expect([last.start, last.end, last.nodeOffset]).toEqual([7, 10, 1]);
  });

  it('drops whitespace-only pieces left at the end of a line', () => {
    const map = buildTextMap(blocksOf('<p>東京<span> </span><b>\u3000</b></p><p>次</p>'));

    expect(map.text).toBe('東京\n次');
    expect(map.segments.map((segment) => segment.node.data)).toEqual(['東京', '次']);
  });

  it('counts UTF-16 code units like the worker', () => {
    const map = buildTextMap(blocksOf('<p>𠮟る</p>'));

    expect(map.text.length).toBe(3);
    expect(map.segments[0]?.end).toBe(3);
  });

  it('replaces lone surrogates the worker would reject, keeping the length', () => {
    const map = buildTextMap(blocksOf('<p>前\ud842後</p>'));

    expect(map.text).toBe('前\ufffd後');
    expectRoundTrip(map);
    expect(isTextMapCurrent(map)).toBe(true);
  });

  it('returns an empty map for empty blocks', () => {
    expect(buildTextMap(blocksOf('<p> </p><div></div>'))).toMatchObject({ text: '', segments: [] });
  });
});

describe('toDomPosition / toTextOffset', () => {
  it('finds the text node and local offset of a character', () => {
    const map = fixtureMap();
    const offset = map.text.indexOf('図書館で、');

    const position = toDomPosition(map, offset);

    expect(position?.node.data).toBe('図書館');
    expect(position?.offset).toBe(0);
  });

  it('uses the end of the previous node for range ends', () => {
    const map = fixtureMap();
    const end = map.text.indexOf('図書館で、') + 3;

    expect(toDomPosition(map, end, 'end')).toMatchObject({ offset: 3 });
    expect(toDomPosition(map, end, 'end')?.node.data).toBe('図書館');
    expect(toDomPosition(map, end, 'start')?.node.data).toBe('で、');
  });

  it('has no DOM position for inserted line breaks, out-of-range or fractional offsets', () => {
    const map = fixtureMap();

    expect(toDomPosition(map, map.text.indexOf('\n'))).toBeNull();
    expect(toDomPosition(map, -1)).toBeNull();
    expect(toDomPosition(map, map.text.length)).toBeNull();
    expect(toDomPosition(map, map.text.length + 1, 'end')).toBeNull();
    expect(toDomPosition(map, 1.5)).toBeNull();
  });

  it('round-trips every offset of the article', () => {
    expectRoundTrip(fixtureMap());
  });

  it('round-trips offsets in trimmed and collapsed nodes', () => {
    const map = buildTextMap(
      blocksOf('<p>\n  東京の\n    <span>町</span>\n   図書館  </p><pre>一\n  二</pre>'),
    );

    expect(map.text).toBe('東京の 町 図書館\n一\n  二');
    expect(map.segments[0]?.nodeOffset).toBe(3);
    expectRoundTrip(map);
  });

  it('clamps positions inside removed whitespace to the nearest kept text', () => {
    const map = buildTextMap(blocksOf('<p>\n  本文  \n  続き</p>'));
    const node = map.segments[0]!.node;

    expect(map.text).toBe('本文 続き');
    expect(toTextOffset(map, node, 0)).toBe(0);
    expect(toTextOffset(map, node, node.data.indexOf('続') - 1)).toBe(3);
    expect(toTextOffset(map, node, node.data.length)).toBe(5);
  });

  it('maps the edges of collapsed whitespace exactly', () => {
    const map = buildTextMap(blocksOf('<p>a  b</p>'));

    expect(map.text).toBe('a b');
    expect(toDomPosition(map, 2, 'end')?.offset).toBe(2);
    expect(toDomPosition(map, 2, 'start')?.offset).toBe(3);
  });

  it('skips children without text when resolving element containers', () => {
    const cases: [string, number, number][] = [
      ['<p>\n <b>東京</b></p>', 0, 0],
      ['<p><ruby>漢<rt>かん</rt></ruby>東京</p>', 0, 0],
      ['<p>東京<br></p>', 2, 2],
      ['<p>東京<span><rt>x</rt></span><br></p>', 3, 2],
    ];
    for (const [html, offset, expected] of cases) {
      const blocks = blocksOf(html);
      expect(toTextOffset(buildTextMap(blocks), blocks[0]!, offset)).toBe(expected);
    }
  });

  it('ignores element containers outside the article blocks', () => {
    const blocks = blocksOf('<p>本文</p>');
    const map = buildTextMap(blocks);

    expect(toTextOffset(map, blocks[0]!.ownerDocument.body, 0)).toBeNull();
  });

  it('accepts element containers the way caret APIs report them', () => {
    const blocks = blocksOf('<p>東京<img src=""><b>町</b></p>');
    const map = buildTextMap(blocks);
    const paragraph = blocks[0]!;

    expect(toTextOffset(map, paragraph, 0)).toBe(0); // 「東京」 앞
    expect(toTextOffset(map, paragraph, 2)).toBe(2); // <b> 앞
    expect(toTextOffset(map, paragraph, 3)).toBe(3); // 끝
    expect(toTextOffset(map, paragraph, 1)).toBe(2); // <img> 앞: 다음 글자로
  });

  it('returns null for nodes outside the map', () => {
    const doc = parse(articleHtml);
    const target = nhkEasy.findArticle(doc, ARTICLE_URL)!;
    const map = buildTextMap(target.blocks);
    const furigana = doc.querySelector('#js-article-body rt')!.firstChild!;

    expect(toTextOffset(map, furigana, 0)).toBeNull();
    expect(toTextOffset(map, doc.querySelector('.article-date')!, 0)).toBeNull();
  });
});

describe('stale maps', () => {
  it('stops resolving positions once a text node changes', () => {
    const map = buildTextMap(blocksOf('<p>東京の町</p>'));
    const node = map.segments[0]!.node;

    node.data = '東';

    expect(isTextMapCurrent(map)).toBe(false);
    expect(toDomPosition(map, 3)).toBeNull();
    expect(toTextOffset(map, node, 0)).toBeNull();
  });

  it.each([
    ['東京の町', '東京の村'],
    ['前\ud842後', '前X後'],
  ])('notices same-length edits in %s', (before, after) => {
    const map = buildTextMap(blocksOf(`<p>${before}</p>`));

    map.segments[0]!.node.data = after;

    expect(isTextMapCurrent(map)).toBe(false);
  });

  it('stops resolving positions once a node is split or removed', () => {
    const blocks = blocksOf('<p>東京の町</p><p>次</p>');
    const map = buildTextMap(blocks);
    const first = map.segments[0]!.node;

    const tail = first.splitText(2);

    expect(isTextMapCurrent(map)).toBe(false);
    expect(toDomPosition(map, 3)).toBeNull();
    expect(toTextOffset(map, tail, 0)).toBeNull();

    blocks[1]!.remove();
    expect(toDomPosition(map, map.text.indexOf('次'))).toBeNull();
  });
});
