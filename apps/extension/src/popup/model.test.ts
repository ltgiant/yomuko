import type { Analysis, Token } from '@yomuko/contracts';
import { describe, expect, it } from 'vitest';
import { fixtureAnalysis, word } from '../hit-test/test-helpers';
import { MAX_ENTRIES, MAX_SENSES, buildPopupModel, dictionaryPosLabel, wordPosLabel } from './model';

const token = (surface: string): Token =>
  fixtureAnalysis.tokens.find((t) => t.surface === surface) as Token;

function withGloss(analysis: Analysis, gloss: Analysis['gloss'], status: Analysis['glossStatus']) {
  return { ...analysis, gloss, glossStatus: status };
}

describe('buildPopupModel', () => {
  it('collects the word, reading, hanja, dictionary and parts', () => {
    const model = buildPopupModel(token('図書館'), fixtureAnalysis);

    expect(model).toMatchObject({
      surface: '図書館',
      reading: 'としょかん',
      lemma: null,
      pos: '명사',
      hanja: [
        { char: '図', ko: '도' },
        { char: '書', ko: '서' },
        { char: '館', ko: '관' },
      ],
      context: null,
      contextStatus: 'disabled',
      parts: [
        { surface: '図書', reading: 'としょ' },
        { surface: '館', reading: 'かん' },
      ],
    });
    expect(model.entries[0]).toEqual({
      headword: '図書館',
      reading: 'としょかん',
      senses: [{ pos: '명사', text: '도서관', lang: 'ko' }],
    });
  });

  it('shows the dictionary form of conjugated words', () => {
    const model = buildPopupModel(token('借りる'), fixtureAnalysis);
    const began = buildPopupModel(
      fixtureAnalysis.tokens.find((t) => t.surface !== t.lemma && t.pos[0] === '動詞')!,
      fixtureAnalysis,
    );

    expect(model.lemma).toBeNull();
    expect(began.lemma).not.toBeNull();
    expect(began.pos).toBe('동사');
  });

  it('hides the reading of kana words', () => {
    expect(buildPopupModel(token('サービス'), fixtureAnalysis).reading).toBeNull();
    expect(buildPopupModel(token('たくさん'), fixtureAnalysis).reading).toBeNull();
  });

  it('falls back to English for senses without a Korean translation', () => {
    const analysis: Analysis = {
      ...fixtureAnalysis,
      tokens: [{ ...word(0, 0, '謎'), dictIds: [1] }],
      dict: {
        '1': {
          headwords: ['謎'],
          readings: ['なぞ'],
          senses: [
            { pos: ['n'], en: ['riddle', 'puzzle'], ko: [] },
            { pos: ['n', 'adj-no'], en: ['mystery'], ko: ['수수께끼', '미스터리'] },
          ],
        },
      },
    };

    expect(buildPopupModel(analysis.tokens[0]!, analysis).entries[0]!.senses).toEqual([
      { pos: '명사', text: 'riddle; puzzle', lang: 'en' },
      { pos: '명사 · の형용사', text: '수수께끼, 미스터리', lang: 'ko' },
    ]);
  });

  it('does not repeat the part of speech of the previous sense', () => {
    const analysis: Analysis = {
      ...fixtureAnalysis,
      tokens: [{ ...word(0, 0, '本'), dictIds: [1] }],
      dict: {
        '1': {
          headwords: ['本'],
          readings: ['ほん'],
          senses: [
            { pos: ['n'], en: ['book'], ko: ['책'] },
            { pos: ['n'], en: ['main'], ko: ['본'] },
            { pos: ['pref'], en: ['this'], ko: ['이'] },
          ],
        },
      },
    };

    expect(buildPopupModel(analysis.tokens[0]!, analysis).entries[0]!.senses.map((s) => s.pos)).toEqual([
      '명사',
      '',
      '접두사',
    ]);
  });

  it('limits entries and senses and skips missing entries', () => {
    const senses = Array.from({ length: MAX_SENSES + 3 }, (_, k) => ({
      pos: ['n'],
      en: [`sense ${k}`],
      ko: [],
    }));
    const dict = Object.fromEntries(
      [1, 2, 3, 4].map((id) => [String(id), { headwords: [], readings: ['よみ'], senses }]),
    );
    const analysis: Analysis = {
      ...fixtureAnalysis,
      tokens: [{ ...word(0, 0, 'よみ'), dictIds: [99, 1, 2, 3, 4] }],
      dict,
    };

    const model = buildPopupModel(analysis.tokens[0]!, analysis);

    expect(model.entries).toHaveLength(MAX_ENTRIES);
    expect(model.entries[0]!.headword).toBe('よみ'); // 표제어가 없으면 읽기
    expect(model.entries[0]!.senses).toHaveLength(MAX_SENSES);
  });

  it('adds the context meaning when the gloss is ready', () => {
    const library = token('図書館');
    const analysis = withGloss(
      fixtureAnalysis,
      {
        tokens: [{ i: library.i, meaningKo: '도서관', note: '공공시설' }],
        sentences: [],
        grammar: [],
      },
      'ready',
    );

    expect(buildPopupModel(library, analysis)).toMatchObject({
      context: { meaning: '도서관', note: '공공시설' },
      contextStatus: 'ready',
    });
    expect(buildPopupModel(token('本'), analysis).context).toBeNull();
  });

  it('ignores blank context meanings', () => {
    const library = token('図書館');
    const analysis = withGloss(
      fixtureAnalysis,
      { tokens: [{ i: library.i, meaningKo: '  ', note: '' }], sentences: [], grammar: [] },
      'ready',
    );

    expect(buildPopupModel(library, analysis).context).toBeNull();
  });

  it('reports a pending gloss', () => {
    const analysis = withGloss(fixtureAnalysis, null, 'pending');

    expect(buildPopupModel(token('本'), analysis).contextStatus).toBe('pending');
  });

  it('applies the initial sound law to the word reading but not to each character', () => {
    const model = buildPopupModel(
      {
        ...word(0, 0, '料理'),
        hanja: [
          { char: '料', ko: ['료'] },
          { char: '理', ko: ['리'] },
        ],
      },
      fixtureAnalysis,
    );

    expect(model.hanjaReading).toBe('요리');
    expect(model.hanja).toEqual([
      { char: '料', ko: '료' },
      { char: '理', ko: '리' },
    ]);
  });

  it('skips hanja without a Korean reading and single-part words', () => {
    const model = buildPopupModel(
      { ...word(0, 0, '々'), hanja: [{ char: '々', ko: [] }], parts: [] },
      fixtureAnalysis,
    );

    expect(model.hanja).toEqual([]);
    expect(model.parts).toEqual([]);
  });
});

describe('part of speech labels', () => {
  it('translates Sudachi parts of speech', () => {
    expect(wordPosLabel(['名詞', '普通名詞'])).toBe('명사');
    expect(wordPosLabel(['形状詞'])).toBe('な형용사');
    expect(wordPosLabel(['未知'])).toBe('未知');
    expect(wordPosLabel([])).toBe('');
  });

  it('translates JMdict codes, keeping at most two known labels', () => {
    expect(dictionaryPosLabel(['v5r', 'vi'])).toBe('5단 동사 · 자동사');
    expect(dictionaryPosLabel(['v1', 'vt', 'n'])).toBe('1단 동사 · 타동사');
    expect(dictionaryPosLabel(['unknown-code'])).toBe('');
    expect(dictionaryPosLabel(['vs-c', 'n-adv'])).toBe('す동사 · 부사적 명사');
    expect(dictionaryPosLabel(['v4r', 'v2a-s'])).toBe('4단 동사 · 2단 동사');
  });
});
