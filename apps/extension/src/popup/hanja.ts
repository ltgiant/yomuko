// 한글 음절 = 0xAC00 + (초성 × 21 + 중성) × 28 + 종성
const SYLLABLE_START = 0xac00;
const SYLLABLE_END = 0xd7a3;
const NIEUN = 2; // ㄴ
const RIEUL = 5; // ㄹ
const IEUNG = 11; // ㅇ
// ㅑ ㅕ ㅖ ㅛ ㅠ ㅣ: 이 모음 앞의 ㄴ·ㄹ은 ㅇ이 된다 (녀→여, 료→요)
const I_LIKE = new Set([2, 6, 7, 12, 17, 20]);

/**
 * 단어 첫 음절에 두음법칙을 적용한다 (한글 맞춤법 제10~12항, 한자어).
 * 녀·뇨·뉴·니 → 여·요·유·이, 랴·려·례·료·류·리 → 야·여·예·요·유·이, 라·래·로·뢰·루·르 → 나·내·노·뇌·누·느.
 */
function initialSoundLaw(syllable: string): string {
  const code = syllable.charCodeAt(0);
  if (syllable.length !== 1 || code < SYLLABLE_START || code > SYLLABLE_END) return syllable;
  const offset = code - SYLLABLE_START;
  const initial = Math.floor(offset / (21 * 28));
  const medial = Math.floor((offset % (21 * 28)) / 28);
  const final = offset % 28;
  let next = initial;
  if (initial === NIEUN && I_LIKE.has(medial)) next = IEUNG;
  else if (initial === RIEUL) next = I_LIKE.has(medial) ? IEUNG : NIEUN;
  if (next === initial) return syllable;
  return String.fromCharCode(SYLLABLE_START + (next * 21 + medial) * 28 + final);
}

/** 글자별 한자음을 이어 단어의 한자음으로 읽는다 (첫 음절에 두음법칙). 예: 料理 료·리 → 요리 */
export function hanjaWordReading(readings: readonly string[]): string {
  const [first, ...rest] = readings;
  return first === undefined ? '' : [initialSoundLaw(first), ...rest].join('');
}
