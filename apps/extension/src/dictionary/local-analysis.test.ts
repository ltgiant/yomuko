import { describe, expect, it } from 'vitest';
import { analyzeLocally, splitSentences, surfaceReading } from './local-analysis';
import { createDictionary } from './lookup';
import { type TestEntry, testPack } from './test-helpers';

const ENTRIES: TestEntry[] = [
  { id: 1, headwords: ['大臣'], readings: ['だいじん'], senses: [[['n'], '장관']], grade: 0 },
  { id: 2, readings: ['が'], senses: [[['prt'], '이/가']], grade: 0 },
  { id: 3, headwords: ['食べる'], readings: ['たべる'], senses: [[['v1', 'vt'], '먹다']], grade: 0 },
  { id: 4, readings: ['テレビ'], senses: [[['n'], '텔레비전']], grade: 0 },
  { id: 5, headwords: ['勉強'], readings: ['べんきょう'], senses: [[['n', 'vs'], '공부']], grade: 0 },
  { id: 6, headwords: ['来る'], readings: ['くる'], senses: [[['vk'], '오다']], grade: 0 },
  { id: 7, headwords: ['高い'], readings: ['たかい'], senses: [[['adj-i'], '높다']], grade: 0 },
];

function dictionary() {
  return createDictionary(testPack(ENTRIES, { 大: ['대'], 臣: ['신'], 食: ['식'] }).source);
}

describe('analyzeLocally', () => {
  it('splits the text into the longest dictionary words and fills the analysis', async () => {
    const analysis = await analyzeLocally('大臣が食べた。', dictionary());

    expect(analysis.tokens.map((t) => [t.surface, t.start, t.end, t.pos[0]])).toEqual([
      ['大臣', 0, 2, '名詞'],
      ['が', 2, 3, '助詞'],
      ['食べた', 3, 6, '動詞'],
      ['。', 6, 7, '補助記号'],
    ]);
    expect(analysis.tokens[2]).toMatchObject({
      i: 2,
      lemma: '食べる',
      reading: 'たべた',
      dictIds: [3],
      hanja: [{ char: '食', ko: ['식'] }],
      parts: [],
    });
    expect(analysis.tokens[0]!.hanja).toEqual([
      { char: '大', ko: ['대'] },
      { char: '臣', ko: ['신'] },
    ]);
    expect(analysis.dict['3']).toEqual({
      headwords: ['食べる'],
      readings: ['たべる'],
      senses: [{ pos: ['v1', 'vt'], ko: ['먹다'], en: [] }],
    });
    expect(Object.keys(analysis.dict).sort()).toEqual(['1', '2', '3']);
    expect(analysis).toMatchObject({
      analysisId: 'local',
      gloss: null,
      glossStatus: 'disabled',
      sentences: [{ s: 0, start: 0, end: 7 }],
    });
  });

  it('keeps unknown Japanese characters as single tokens and groups other runs', async () => {
    const analysis = await analyzeLocally('ゑ 1か月!', dictionary());

    expect(analysis.tokens.map((t) => [t.surface, t.pos[0], t.dictIds])).toEqual([
      ['ゑ', '名詞', []],
      [' ', '空白', []],
      ['1', '名詞', []],
      ['か', '名詞', []],
      ['月', '名詞', []],
      ['!', '補助記号', []],
    ]);
  });

  it('reads kana words as written and suru nouns with their ending', async () => {
    const analysis = await analyzeLocally('テレビで勉強した', dictionary());
    const [tv, , study] = analysis.tokens;

    expect(tv).toMatchObject({ surface: 'テレビ', reading: 'テレビ', lemma: 'テレビ' });
    expect(study).toMatchObject({
      surface: '勉強した',
      reading: 'べんきょうした',
      lemma: '勉強',
      pos: ['名詞'],
    });
  });
});

describe('surfaceReading', () => {
  it.each([
    ['食べた', '食べる', 'たべる', 'たべた'],
    ['高かった', '高い', 'たかい', 'たかかった'],
    ['勉強した', '勉強', 'べんきょう', 'べんきょうした'],
    ['大臣', '大臣', 'だいじん', 'だいじん'],
    ['来た', '来る', 'くる', 'きた'],
    ['来ない', '来る', 'くる', 'こない'],
    ['来れば', '来る', 'くる', 'くれば'],
  ])('%s (%s %s) → %s', (surface, form, reading, expected) => {
    expect(surfaceReading(surface, form, reading)).toBe(expected);
  });

  it('gives up when the dictionary reading does not end like the dictionary form', () => {
    expect(surfaceReading('行った', '行く', 'ゆき')).toBeNull();
  });
});

describe('splitSentences', () => {
  it('splits at sentence ends but not inside quotes, and trims spaces', () => {
    const text = '「行く。」と言った。 次です！？\n改行';

    expect(splitSentences(text).map(({ start, end }) => text.slice(start, end))).toEqual([
      '「行く。」と言った。',
      '次です！？',
      '改行',
    ]);
  });

  it('keeps closing brackets with the sentence and resets quotes at line breaks', () => {
    const text = '「終わり。」\n「閉じない。\n次。';

    expect(splitSentences(text).map(({ start, end }) => text.slice(start, end))).toEqual([
      '「終わり。」',
      '「閉じない。',
      '次。',
    ]);
  });
});
