import { describe, expect, it } from 'vitest';
import { COPULA, type Deinflection, type Reason, WORD_TYPES, deinflect } from './deinflect';
import { FLAGS } from './format';

const { v1: V1, v5: V5, vk: VK, vs: VS, adjI: ADJ_I, vsNoun: VS_NOUN } = FLAGS;

function find(word: string, text: string, type: number): Deinflection | undefined {
  return deinflect(word).find((item) => item.text === text && (item.type & type) !== 0);
}

describe('deinflect', () => {
  it('always returns the word itself first, with every type and no reasons', () => {
    const [first] = deinflect('食べる');

    expect(first).toEqual({ text: '食べる', type: expect.any(Number), reasons: [] });
    expect(first!.type & WORD_TYPES).toBe(WORD_TYPES);
  });

  it.each<[string, string, number, Reason[]]>([
    // 1단
    ['食べた', '食べる', V1, ['past']],
    ['食べて', '食べる', V1, ['te']],
    ['食べない', '食べる', V1, ['negative']],
    ['食べなかった', '食べる', V1, ['negative', 'past']],
    ['食べなくて', '食べる', V1, ['negative', 'te']],
    ['食べなければ', '食べる', V1, ['negative', 'ba']],
    ['食べます', '食べる', V1, ['polite']],
    ['食べました', '食べる', V1, ['polite', 'past']],
    ['食べませんでした', '食べる', V1, ['polite', 'negative', 'past']],
    ['食べましょう', '食べる', V1, ['polite', 'volitional']],
    ['食べたい', '食べる', V1, ['desire']],
    ['食べたかった', '食べる', V1, ['desire', 'past']],
    ['食べられる', '食べる', V1, ['passive']],
    ['食べれる', '食べる', V1, ['potential']],
    ['食べさせる', '食べる', V1, ['causative']],
    ['食べさせられなかった', '食べる', V1, ['causative', 'passive', 'negative', 'past']],
    ['食べよう', '食べる', V1, ['volitional']],
    ['食べろ', '食べる', V1, ['imperative']],
    ['食べれば', '食べる', V1, ['ba']],
    ['食べたら', '食べる', V1, ['tara']],
    ['食べながら', '食べる', V1, ['nagara']],
    ['食べている', '食べる', V1, ['progressive']],
    ['食べてる', '食べる', V1, ['progressive']],
    ['食べていた', '食べる', V1, ['progressive', 'past']],
    ['食べています', '食べる', V1, ['progressive', 'polite']],
    ['食べちゃった', '食べる', V1, ['teshimau', 'past']],
    ['食べず', '食べる', V1, ['zu']],
    // 5단
    ['書いた', '書く', V5, ['past']],
    ['書いて', '書く', V5, ['te']],
    ['書かない', '書く', V5, ['negative']],
    ['書かなかった', '書く', V5, ['negative', 'past']],
    ['書きます', '書く', V5, ['polite']],
    ['書きたかった', '書く', V5, ['desire', 'past']],
    ['書かれる', '書く', V5, ['passive']],
    ['書かせる', '書く', V5, ['causative']],
    ['書かされた', '書く', V5, ['causativePassive', 'past']],
    ['書ける', '書く', V5, ['potential']],
    ['書けば', '書く', V5, ['ba']],
    ['書こう', '書く', V5, ['volitional']],
    ['書け', '書く', V5, ['imperative']],
    ['書き', '書く', V5, ['stem']],
    ['書いておく', '書く', V5, ['teoku']],
    ['書いとく', '書く', V5, ['teoku']],
    ['泳いで', '泳ぐ', V5, ['te']],
    ['泳いだ', '泳ぐ', V5, ['past']],
    ['話した', '話す', V5, ['past']],
    ['待った', '待つ', V5, ['past']],
    ['死んだ', '死ぬ', V5, ['past']],
    ['遊んで', '遊ぶ', V5, ['te']],
    ['読んでいる', '読む', V5, ['progressive']],
    ['取った', '取る', V5, ['past']],
    ['買った', '買う', V5, ['past']],
    ['買わない', '買う', V5, ['negative']],
    ['買っちゃった', '買う', V5, ['teshimau', 'past']],
    ['行った', '行く', V5, ['past']],
    ['行って', '行く', V5, ['te']],
    ['いった', 'いく', V5, ['past']],
    ['読んじゃう', '読む', V5, ['teshimau']],
    // する·くる
    ['した', 'する', VS, ['past']],
    ['しない', 'する', VS, ['negative']],
    ['します', 'する', VS, ['polite']],
    ['させられた', 'する', VS, ['causative', 'passive', 'past']],
    ['勉強した', '勉強する', VS, ['past']],
    ['勉強した', '勉強', VS_NOUN, ['past']],
    ['勉強しています', '勉強', VS_NOUN, ['progressive', 'polite']],
    ['来た', '来る', VK, ['past']],
    ['来ない', '来る', VK, ['negative']],
    ['来られる', '来る', VK, ['passive']],
    ['来れば', '来る', VK, ['ba']],
    ['来い', '来る', VK, ['imperative']],
    ['きた', 'くる', VK, ['past']],
    ['こない', 'くる', VK, ['negative']],
    ['きます', 'くる', VK, ['polite']],
    ['こよう', 'くる', VK, ['volitional']],
    // い형용사
    ['高かった', '高い', ADJ_I, ['past']],
    ['高くない', '高い', ADJ_I, ['negative']],
    ['高くなかった', '高い', ADJ_I, ['negative', 'past']],
    ['高くて', '高い', ADJ_I, ['te']],
    ['高く', '高い', ADJ_I, ['adverb']],
    ['高ければ', '高い', ADJ_I, ['ba']],
    ['高さ', '高い', ADJ_I, ['noun']],
    ['高そう', '高い', ADJ_I, ['sou']],
    ['高すぎる', '高い', ADJ_I, ['sugiru']],
    ['よかった', 'よい', ADJ_I, ['past']],
    // 계사
    ['でした', 'です', COPULA, ['past']],
    ['でしょう', 'です', COPULA, ['volitional']],
    ['だった', 'だ', COPULA, ['past']],
    ['だろう', 'だ', COPULA, ['volitional']],
  ])('%s → %s', (word, text, type, reasons) => {
    expect(find(word, text, type)?.reasons).toEqual(reasons);
  });

  it('keeps the plain past of a verb ending in て out of the progressive chain', () => {
    // 捨てる 자체는 1단 동사다. てる → て 규칙이 다시 捨てる로 돌아와도 그 이유는 붙지 않는다
    const results = deinflect('捨てる').filter((item) => item.text === '捨てる');

    expect(results[0]!.reasons).toEqual([]);
  });

  it('does not strip a whole word down to nothing', () => {
    expect(deinflect('た').map((item) => item.text)).toEqual(['た']);
    expect(deinflect('する').map((item) => item.text)).not.toContain('');
  });

  it('returns each text and type once', () => {
    const results = deinflect('食べさせられなかった');
    const keys = results.map((item) => `${item.text}:${item.type}`);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('stays bounded on long inputs', () => {
    expect(deinflect('食べさせられたくなかったでしょう').length).toBeLessThan(200);
  });
});
