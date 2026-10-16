import type { Analysis, Token } from '@yomuko/contracts';
import { hanjaWordReading } from './hanja';

export const MAX_ENTRIES = 3;
export const MAX_SENSES = 5;

export interface PopupSense {
  readonly pos: string;
  readonly text: string;
  /** 한국어 번역이 없으면(번역 전·숨김 아님) 영어 뜻을 대신 보여준다 */
  readonly lang: 'ko' | 'en';
}

export interface PopupEntry {
  readonly headword: string;
  readonly reading: string;
  readonly senses: readonly PopupSense[];
}

export interface PopupModel {
  readonly surface: string;
  /** 표층형과 같으면(가나로 쓴 말) null */
  readonly reading: string | null;
  /** 활용형이면 사전형, 아니면 null */
  readonly lemma: string | null;
  readonly pos: string;
  /** 단어의 한자음 (첫 음절에 두음법칙 적용, 예: 料理 → 요리). 한자가 없으면 빈 문자열 */
  readonly hanjaReading: string;
  /** 글자별 대표 한자음 (사전형 그대로, 예: 料 료) */
  readonly hanja: readonly { readonly char: string; readonly ko: string }[];
  readonly context: { readonly meaning: string; readonly note: string | null } | null;
  readonly contextStatus: Analysis['glossStatus'];
  readonly entries: readonly PopupEntry[];
  /** 복합어의 구성 단어(Sudachi Mode A). 둘 이상일 때만 */
  readonly parts: readonly { readonly surface: string; readonly reading: string }[];
}

const WORD_POS: Record<string, string> = {
  名詞: '명사',
  代名詞: '대명사',
  動詞: '동사',
  形容詞: '형용사',
  形状詞: 'な형용사',
  副詞: '부사',
  連体詞: '연체사',
  接続詞: '접속사',
  感動詞: '감탄사',
  助詞: '조사',
  助動詞: '조동사',
  接頭辞: '접두사',
  接尾辞: '접미사',
  記号: '기호',
};

// JMdict 품사 코드 (entity 이름). 자주 나오는 것만 옮기고 나머지는 보여주지 않는다
const DICTIONARY_POS: Record<string, string> = {
  n: '명사',
  pn: '대명사',
  num: '수사',
  ctr: '조수사',
  v1: '1단 동사',
  'v1-s': '1단 동사',
  vk: 'カ변 동사',
  vs: 'する동사',
  'vs-i': 'する동사',
  'vs-s': 'する동사',
  vz: 'ずる동사',
  vi: '자동사',
  vt: '타동사',
  'adj-i': 'い형용사',
  'adj-ix': 'い형용사',
  'adj-na': 'な형용사',
  'adj-no': 'の형용사',
  'adj-pn': '연체사',
  'adj-t': 'たる형용사',
  'adj-f': '연체 수식',
  adv: '부사',
  'adv-to': '부사(と)',
  prt: '조사',
  'aux-v': '조동사',
  'aux-adj': '보조 형용사',
  aux: '조동사',
  conj: '접속사',
  int: '감탄사',
  exp: '표현',
  cop: '계사',
  pref: '접두사',
  'n-pref': '명사 접두사',
  suf: '접미사',
  'n-suf': '명사 접미사',
  'vs-c': 'す동사',
  vr: 'ラ변 동사',
  vn: 'ナ변 동사',
  'n-adv': '부사적 명사',
  'n-t': '시간 명사',
  'adj-ku': 'く형용사(고어)',
  'adj-shiku': 'しく형용사(고어)',
  'adj-nari': 'なり형용사(고어)',
  unc: '미분류',
};

// 활용 종류가 많은 계열은 앞부분으로 묶는다 (v5r, v5k-s …)
const DICTIONARY_POS_PREFIX: readonly [string, string][] = [
  ['v5', '5단 동사'],
  ['v4', '4단 동사'],
  ['v2', '2단 동사'],
];

/** Sudachi 품사(대분류)의 한국어 이름 */
export function wordPosLabel(pos: readonly string[]): string {
  const major = pos[0];
  return major === undefined ? '' : (WORD_POS[major] ?? major);
}

function dictionaryCodeLabel(code: string): string | undefined {
  return DICTIONARY_POS[code] ?? DICTIONARY_POS_PREFIX.find(([prefix]) => code.startsWith(prefix))?.[1];
}

/** JMdict 품사 코드의 한국어 이름. 아는 것 두 개까지 */
export function dictionaryPosLabel(codes: readonly string[]): string {
  const labels = codes.map(dictionaryCodeLabel).filter((label) => label !== undefined);
  return [...new Set(labels)].slice(0, 2).join(' · ');
}

function entriesOf(token: Token, analysis: Analysis): PopupEntry[] {
  return token.dictIds
    .map((id) => analysis.dict[String(id)])
    .filter((entry) => entry !== undefined)
    .slice(0, MAX_ENTRIES)
    .map((entry) => ({
      headword: entry.headwords[0] ?? entry.readings[0] ?? token.lemma,
      reading: entry.readings[0] ?? '',
      senses: entry.senses.slice(0, MAX_SENSES).map((sense, k, senses) => {
        const pos = dictionaryPosLabel(sense.pos);
        // 앞 뜻과 같은 품사는 다시 쓰지 않는다
        const previous = k > 0 ? dictionaryPosLabel(senses[k - 1]!.pos) : null;
        return {
          pos: pos === previous ? '' : pos,
          text: sense.ko.length > 0 ? sense.ko.join(', ') : sense.en.join('; '),
          lang: sense.ko.length > 0 ? ('ko' as const) : ('en' as const),
        };
      }),
    }));
}

/** 팝업에 보여줄 내용 (F2). 문맥 뜻은 LLM 풀이가 준비됐을 때만 */
export function buildPopupModel(token: Token, analysis: Analysis): PopupModel {
  const gloss = analysis.gloss?.tokens.find((item) => item.i === token.i);
  const hanja = token.hanja.flatMap((item) => {
    const ko = item.ko[0];
    return ko === undefined ? [] : [{ char: item.char, ko }];
  });
  return {
    surface: token.surface,
    reading: token.reading === token.surface ? null : token.reading,
    lemma: token.lemma === token.surface ? null : token.lemma,
    pos: wordPosLabel(token.pos),
    hanjaReading: hanjaWordReading(hanja.map((item) => item.ko)),
    hanja,
    context:
      analysis.glossStatus === 'ready' && gloss?.meaningKo.trim()
        ? { meaning: gloss.meaningKo, note: gloss.note?.trim() || null }
        : null,
    contextStatus: analysis.glossStatus,
    entries: entriesOf(token, analysis),
    parts:
      token.parts.length > 1
        ? token.parts.map((part) => ({ surface: part.surface, reading: part.reading }))
        : [],
  };
}
