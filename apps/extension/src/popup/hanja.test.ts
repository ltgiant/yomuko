import { describe, expect, it } from 'vitest';
import { hanjaWordReading } from './hanja';

describe('hanjaWordReading', () => {
  it.each([
    ['요리', ['료', '리']], // 料理: 랴·려·례·료·류·리 → 야·여·예·요·유·이
    ['역사', ['력', '사']], // 歴史
    ['예의', ['례', '의']], // 礼儀
    ['여성', ['녀', '성']], // 女性: 녀·뇨·뉴·니 → 여·요·유·이
    ['익명', ['닉', '명']], // 匿名
    ['노인', ['로', '인']], // 老人: 라·래·로·뢰·루·르 → 나·내·노·뇌·누·느
    ['냉방', ['랭', '방']], // 冷房
    ['내년', ['래', '년']], // 来年 (가운데 년은 그대로)
    ['농림수산대신', ['농', '림', '수', '산', '대', '신']], // 가운데 림은 그대로
    ['도서관', ['도', '서', '관']],
  ])('reads the word as %s', (expected, readings) => {
    expect(hanjaWordReading(readings)).toBe(expected);
  });

  it('leaves non-Hangul and empty input alone', () => {
    expect(hanjaWordReading([])).toBe('');
    expect(hanjaWordReading(['A', '리'])).toBe('A리');
  });
});
