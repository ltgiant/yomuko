import { describe, expect, it } from 'vitest';
import { createDictionary } from './lookup';
import { type TestEntry, testPack } from './test-helpers';

const ENTRIES: TestEntry[] = [
  { id: 1, headwords: ['食べる'], readings: ['たべる'], senses: [[['v1', 'vt'], '먹다']], grade: 0 },
  { id: 2, headwords: ['食べ物'], readings: ['たべもの'], senses: [[['n'], '음식']], grade: 0 },
  { id: 3, headwords: ['食'], readings: ['しょく'], senses: [[['n'], '식사']], grade: 1 },
  { id: 4, headwords: ['高い'], readings: ['たかい'], senses: [[['adj-i'], '높다']], grade: 0 },
  { id: 5, headwords: ['高さ'], readings: ['たかさ'], senses: [[['n'], '높이']], grade: 0 },
  {
    id: 6,
    headwords: ['居る'],
    readings: ['いる'],
    senses: [[['v1'], '있다']],
    grade: 0,
    nf: 20,
    usuallyKana: true,
  },
  {
    id: 7,
    headwords: ['要る'],
    readings: ['いる'],
    senses: [[['v5r'], '필요하다']],
    grade: 0,
    nf: 5,
    usuallyKana: true,
  },
  { id: 8, headwords: ['射る'], readings: ['いる'], senses: [[['v1'], '쏘다']] },
  { id: 9, headwords: ['勉強'], readings: ['べんきょう'], senses: [[['n', 'vs'], '공부']], grade: 0 },
  { id: 10, readings: ['テレビ'], senses: [[['n'], '텔레비전']], grade: 0 },
  { id: 11, headwords: ['一手'], readings: ['いって'], senses: [[['n'], '한 수']] },
  { id: 12, headwords: ['行く'], readings: ['いく'], senses: [[['v5k-s'], '가다']], grade: 0 },
  { id: 13, headwords: ['言う'], readings: ['いう'], senses: [[['v5u'], '말하다']], grade: 0 },
  { id: 14, headwords: ['来る'], readings: ['くる'], senses: [[['vk'], '오다']], grade: 0 },
  { id: 15, headwords: ['大臣'], readings: ['だいじん'], senses: [[['n'], '장관']], grade: 0 },
  { id: 16, headwords: ['大'], readings: ['だい'], senses: [[['pref'], '큰']], grade: 1 },
  { id: 20, headwords: ['野'], readings: ['の'], senses: [[['n'], '들']], grade: 0, nf: 4 },
  { id: 21, headwords: ['乃', '之'], readings: ['の'], senses: [[['prt'], '의']], grade: 0 },
  { id: 22, headwords: ['人'], readings: ['じん'], senses: [[['suf'], '~인']], grade: 0 },
  { id: 23, headwords: ['人'], readings: ['ひと'], senses: [[['n'], '사람']], grade: 0 },
  { id: 24, headwords: ['元', '本'], readings: ['もと'], senses: [[['n'], '근원']], grade: 0, nf: 5 },
  { id: 25, headwords: ['本'], readings: ['ほん'], senses: [[['n'], '책']], grade: 0 },
  { id: 26, headwords: ['行う'], readings: ['おこなう'], senses: [[['v5u'], '행하다']], grade: 0, nf: 3 },
  { id: 27, readings: ['のに'], senses: [[['prt'], '~는데']], grade: 0 },
  { id: 28, readings: ['ニュース'], senses: [[['n'], '뉴스']], grade: 0 },
  { id: 29, headwords: ['サボる'], readings: ['サボる'], senses: [[['v5r'], '땡땡이치다']], grade: 1 },
  { id: 30, readings: ['が'], senses: [[['prt'], '이/가']], grade: 0 },
  { id: 31, readings: ['ガス'], senses: [[['n'], '가스']], grade: 0 },
  {
    id: 32,
    headwords: ['良い'],
    readings: ['いい'],
    senses: [[['adj-ix'], '좋다']],
    grade: 0,
    usuallyKana: true,
  },
  { id: 33, headwords: ['彼'], readings: ['あれ'], senses: [[['pn'], '저것']], grade: 0, usuallyKana: true },
  {
    id: 34,
    headwords: ['有る'],
    readings: ['ある'],
    senses: [[['v5r-i'], '있다']],
    grade: 0,
    usuallyKana: true,
  },
  { id: 35, headwords: ['掻く'], readings: ['かく'], senses: [[['v5k'], '긁다']], grade: 0 },
  { id: 36, headwords: ['買う'], readings: ['かう'], senses: [[['v5u'], '사다']], grade: 0 },
];

function dictionary() {
  const { source, loads } = testPack(ENTRIES, { 大: ['대'], 臣: ['신'], 食: ['식'] });
  return { dict: createDictionary(source), loads };
}

async function ids(text: string): Promise<number[]> {
  return (await dictionary().dict.lookup(text)).map((match) => match.id);
}

describe('createDictionary().lookup', () => {
  it('finds the longest headword at the start of the text', async () => {
    const [match, ...rest] = await dictionary().dict.lookup('食べ物を買う');

    expect(match).toMatchObject({ id: 2, length: 3, dictionaryForm: '食べ物', reasons: [] });
    expect(match!.entry).toEqual({
      headwords: ['食べ物'],
      readings: ['たべもの'],
      senses: [{ pos: ['n'], ko: ['음식'], en: [] }],
    });
    expect(rest).toEqual([]);
  });

  it('deinflects the text and reports how', async () => {
    const [match] = await dictionary().dict.lookup('食べたかった。');

    expect(match).toMatchObject({
      id: 1,
      length: 6,
      dictionaryForm: '食べる',
      reasons: ['desire', 'past'],
    });
  });

  it('accepts a deinflection only when the entry has that word type', async () => {
    // った → る는 5단 동사 규칙이라 1단 동사인 居る·射る는 맞지 않는다
    const found = await ids('いった');

    expect(found).toEqual(expect.arrayContaining([12, 13, 7]));
    expect(found).not.toContain(6);
    expect(found).not.toContain(8);
  });

  it('prefers the usual entry for common kana verbs over the newspaper rank', async () => {
    expect(await ids('いる')).toEqual([6, 7, 8]);
  });

  it('puts common verbs ahead of rare words reached only by their reading', async () => {
    // いって는 行く·言う의 て형이자 要る의 て형. 읽기로만 닿는 드문 一手는 밀린다
    expect(await ids('いって')).toEqual([12, 13, 7]);
  });

  it('prefers the common verb for its kanji spelling too', async () => {
    // 行った는 行う(おこなった)의 과거이기도 하지만 行く(いった)가 훨씬 흔하다
    expect((await ids('行った')).slice(0, 2)).toEqual([12, 26]);
  });

  it('does not let the common-verb rule pick a stem or imperative over a plain word', async () => {
    expect((await ids('いい'))[0]).toBe(32);
    expect((await ids('あれ'))[0]).toBe(33);
  });

  it('applies the irregular って·った of 行く only to 行く', async () => {
    expect(await ids('かった')).toEqual([36]);
  });

  it('reads short hiragana as particles before content words', async () => {
    expect(await ids('の')).toEqual([21, 20]);
  });

  it('puts entries that are only affixes after standalone words', async () => {
    expect(await ids('人')).toEqual([23, 22]);
  });

  it('prefers entries whose main spelling is the text', async () => {
    expect(await ids('本')).toEqual([25, 24]);
  });

  it('keeps an exact headword ahead of an equally common deinflection', async () => {
    expect(await ids('高さ')).toEqual([5, 4]);
  });

  it('matches katakana through the normalized key', async () => {
    const [match] = await dictionary().dict.lookup('テレビを見る');

    expect(match).toMatchObject({ id: 10, length: 3, dictionaryForm: 'テレビ' });
  });

  it('finds the noun of a suru verb', async () => {
    const [match] = await dictionary().dict.lookup('勉強した。');

    expect(match).toMatchObject({ id: 9, length: 4, dictionaryForm: '勉強', reasons: ['past'] });
  });

  it('finds irregular kuru forms written with kanji', async () => {
    const [match] = await dictionary().dict.lookup('来た');

    expect(match).toMatchObject({ id: 14, dictionaryForm: '来る', reasons: ['past'] });
  });

  it('does not join hiragana and katakana unless the dictionary spells the word that way', async () => {
    // の + ニ를 정규화하면 のに(조사)가 되지만, 사전의 のに는 히라가나로만 쓴다
    const matches = await dictionary().dict.lookup('のニュースです');

    expect(matches[0]).toMatchObject({ id: 21, length: 1 });
    expect(matches.every((match) => match.length === 1)).toBe(true);
    expect(await dictionary().dict.lookup('ニュースです')).toMatchObject([{ id: 28, length: 4 }]);
  });

  it('does not read hiragana as a word that is only written in katakana', async () => {
    // がすき의 がす는 ガス(가스)가 아니다
    expect(await ids('がすき')).toEqual([30]);
    expect(await ids('ガス')).toEqual([31]);
  });

  it('keeps words whose dictionary spelling mixes katakana and hiragana', async () => {
    const [match] = await dictionary().dict.lookup('サボった');

    expect(match).toMatchObject({ id: 29, length: 4, dictionaryForm: 'サボる' });
  });

  it('stops at characters that are not Japanese', async () => {
    expect(await dictionary().dict.lookup('大臣、それから')).toMatchObject([{ id: 15, length: 2 }]);
    expect(await dictionary().dict.lookup('ABC')).toEqual([]);
    expect(await dictionary().dict.lookup('')).toEqual([]);
  });

  it('returns nothing when no prefix is in the dictionary', async () => {
    expect(await dictionary().dict.lookup('ゑゑ')).toEqual([]);
  });

  it('reads entry bodies only for the matches it returns', async () => {
    const { dict, loads } = dictionary();

    await dict.lookup('食べ物');

    expect(loads.filter((load) => load.startsWith('b/'))).toEqual(['b/2']);
    expect(loads).not.toContain('hanja');
  });
});

describe('createDictionary().options', () => {
  it('lists every matching length with a cost that penalizes kanji words read from kana', async () => {
    const words = await dictionary().dict.options('食べ物を');

    expect(words.map(({ length, cost }) => ({ length, cost }))).toEqual([
      { length: 3, cost: 10 },
      { length: 1, cost: 11 }, // 食은 우선순위 등급 1
    ]);
    expect((await words[1]!.matches()).map((match) => match.id)).toEqual([3]);

    // いって: 가장 싼 후보는 보통 가나로 쓰는 要る의 て형 (10 + 활용 1)
    const kana = await dictionary().dict.options('いって');
    expect(kana.map(({ length, cost }) => ({ length, cost }))).toEqual([{ length: 3, cost: 11 }]);
    expect((await kana[0]!.matches()).map((match) => match.id)).toEqual([12, 13, 7]);
  });

  it('returns nothing for text that is not Japanese', async () => {
    expect(await dictionary().dict.options('ABC')).toEqual([]);
  });
});

describe('createDictionary().hanja', () => {
  it('tries the hanja table again after a failed read', async () => {
    const { source } = testPack(ENTRIES, { 大: ['대'] });
    let calls = 0;
    const flaky = {
      ...source,
      hanja: () => (calls++ === 0 ? Promise.reject(new Error('offline')) : source.hanja()),
    };
    const dict = createDictionary(flaky);

    await expect(dict.hanja('大')).rejects.toThrow('offline');
    expect(await dict.hanja('大')).toEqual([{ char: '大', ko: ['대'] }]);
  });

  it('returns the Korean readings of each kanji it knows, in order', async () => {
    const { dict, loads } = dictionary();

    expect(await dict.hanja('大臣が食べる')).toEqual([
      { char: '大', ko: ['대'] },
      { char: '臣', ko: ['신'] },
      { char: '食', ko: ['식'] },
    ]);
    await dict.hanja('大');
    expect(loads.filter((load) => load === 'hanja')).toHaveLength(1);
  });
});
