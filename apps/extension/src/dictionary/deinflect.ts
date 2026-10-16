import { FLAGS } from './format';

/**
 * 활용형을 사전형 후보로 되돌린다 (ADR-9, task L2). 서버 형태소 분석 없이 사전을 찾기 위함이다.
 *
 * 규칙은 활용 어미를 바꿔 쓰는 표(from → to)이고, 한 번 되돌린 결과를 다시 되돌려 겹친 활용
 * (食べさせられなかった)도 푼다. 각 규칙은 입력이 어떤 종류의 말이어야 하는지(in)와 결과가 어떤
 * 종류인지(out)를 가진다. 결과가 사전 항목의 활용 종류(팩 플래그)와 맞아야 후보가 된다.
 * 규칙은 일본어 문법에서 직접 만들었다(외부 사전 데이터를 가져오지 않음).
 */

export type Reason =
  | 'past'
  | 'te'
  | 'negative'
  | 'zu'
  | 'polite'
  | 'volitional'
  | 'imperative'
  | 'ba'
  | 'tara'
  | 'tari'
  | 'potential'
  | 'passive'
  | 'causative'
  | 'causativePassive'
  | 'desire'
  | 'nagara'
  | 'sou'
  | 'sugiru'
  | 'nasai'
  | 'stem'
  | 'adverb'
  | 'noun'
  | 'progressive'
  | 'teoku'
  | 'teshimau'
  | 'tearu';

export interface Deinflection {
  readonly text: string;
  /** 이 글이 될 수 있는 말의 종류 (비트 합) */
  readonly type: number;
  /** 바깥 활용부터가 아니라 사전형에 가까운 것부터 (食べなかった: negative, past) */
  readonly reasons: readonly Reason[];
}

const V1 = FLAGS.v1;
const V5 = FLAGS.v5;
const VK = FLAGS.vk;
const VS = FLAGS.vs;
const ADJ_I = FLAGS.adjI;
const VS_NOUN = FLAGS.vsNoun;
/** 사전 항목이 가질 수 있는 활용 종류. 되돌린 결과는 이 중 하나가 항목과 맞아야 한다 */
export const WORD_TYPES = V1 | V5 | VK | VS | ADJ_I | VS_NOUN;
// 중간 단계: ます형, て형, 페이지에 쓰인 그대로의 말
const MASU = 1 << 16;
const TE = 1 << 17;
const SURFACE = 1 << 18;
/** 계사(です·だ). 팩 플래그에 종류가 없으므로 키만 맞으면 받는다 */
export const COPULA = 1 << 19;
const ANY = WORD_TYPES | MASU | TE | SURFACE | COPULA;

// 결과가 너무 많아지지 않게 막는다 (규칙 표가 잘못돼 고리가 생겨도 멈춘다)
const MAX_RESULTS = 200;

interface Rule {
  readonly from: string;
  readonly to: string;
  readonly in: number;
  readonly out: number;
  readonly reasons: readonly Reason[];
  /** 어간 없이 말 전체가 바뀌는 규칙 (した → する, きた → くる) */
  readonly whole: boolean;
  /** て형 보조 동사(ている 등)를 푼 뒤 남은 て형이면 이유를 덧붙이지 않는다 */
  readonly quietAfterChain: boolean;
}

// 5단 동사: [사전형 어미, あ단, い단, え단, お단, て형, た형]
const GODAN: readonly (readonly [string, string, string, string, string, string, string])[] = [
  ['う', 'わ', 'い', 'え', 'お', 'って', 'った'],
  ['く', 'か', 'き', 'け', 'こ', 'いて', 'いた'],
  ['ぐ', 'が', 'ぎ', 'げ', 'ご', 'いで', 'いだ'],
  ['す', 'さ', 'し', 'せ', 'そ', 'して', 'した'],
  ['つ', 'た', 'ち', 'て', 'と', 'って', 'った'],
  ['ぬ', 'な', 'に', 'ね', 'の', 'んで', 'んだ'],
  ['ぶ', 'ば', 'び', 'べ', 'ぼ', 'んで', 'んだ'],
  ['む', 'ま', 'み', 'め', 'も', 'んで', 'んだ'],
  ['る', 'ら', 'り', 'れ', 'ろ', 'って', 'った'],
];

// 동사 공통 활용: [붙는 단, 어미, 입력 종류, 이유]
type Stem = 'a' | 'i' | 'e' | 'o' | 'te' | 'ta';
const VERB_FORMS: readonly (readonly [Stem, string, number, Reason])[] = [
  ['a', 'ない', ADJ_I, 'negative'],
  ['a', 'ず', SURFACE, 'zu'],
  ['i', 'ます', MASU, 'polite'],
  ['i', 'たい', ADJ_I, 'desire'],
  ['i', 'ながら', SURFACE, 'nagara'],
  ['i', 'そう', SURFACE, 'sou'],
  ['i', 'すぎる', V1, 'sugiru'],
  ['i', 'なさい', SURFACE, 'nasai'],
  ['te', '', SURFACE | TE, 'te'],
  ['ta', '', SURFACE, 'past'],
  ['ta', 'ら', SURFACE, 'tara'],
  ['ta', 'り', SURFACE, 'tari'],
];

function chau(te: string): string {
  return te.endsWith('で') ? `${te.slice(0, -1)}じゃう` : `${te.slice(0, -1)}ちゃう`;
}

function buildRules(): Rule[] {
  const rules: Rule[] = [];
  const add = (
    from: string,
    to: string,
    input: number,
    out: number,
    reasons: readonly Reason[],
    { whole = false } = {},
  ): void => {
    rules.push({
      from,
      to,
      in: input,
      out,
      reasons,
      whole,
      quietAfterChain: reasons.length === 1 && reasons[0] === 'te',
    });
  };

  for (const [dict, a, i, e, o, te, ta] of GODAN) {
    const stems: Record<Stem, string> = { a, i, e, o, te, ta };
    for (const [stem, ending, input, reason] of VERB_FORMS) {
      add(stems[stem] + ending, dict, input, V5, [reason]);
    }
    add(`${a}れる`, dict, V1, V5, ['passive']);
    add(`${a}せる`, dict, V1, V5, ['causative']);
    if (dict !== 'す') add(`${a}される`, dict, V1, V5, ['causativePassive']);
    add(i, dict, SURFACE, V5, ['stem']);
    add(`${e}る`, dict, V1, V5, ['potential']);
    add(`${e}ば`, dict, SURFACE, V5, ['ba']);
    add(e, dict, SURFACE, V5, ['imperative']);
    add(`${o}う`, dict, SURFACE, V5, ['volitional']);
    add(chau(te), dict, V5, V5, ['teshimau']);
  }
  // 行く의 て형·た형은 불규칙(行って, 行った). 다른 く동사(書く → 書いた)에는 쓰지 않는다
  for (const head of ['行', 'い', 'ゆ']) {
    const iku = { whole: true };
    add(`${head}って`, `${head}く`, SURFACE | TE, V5, ['te'], iku);
    add(`${head}った`, `${head}く`, SURFACE, V5, ['past'], iku);
    add(`${head}ったら`, `${head}く`, SURFACE, V5, ['tara'], iku);
    add(`${head}ったり`, `${head}く`, SURFACE, V5, ['tari'], iku);
    add(`${head}っちゃう`, `${head}く`, V5, V5, ['teshimau'], iku);
  }

  // 1단 동사
  for (const [stem, ending, input, reason] of VERB_FORMS) {
    add((stem === 'te' ? 'て' : stem === 'ta' ? 'た' : '') + ending, 'る', input, V1, [reason]);
  }
  add('られる', 'る', V1, V1, ['passive']);
  add('れる', 'る', V1, V1, ['potential']); // ら抜き
  add('させる', 'る', V1, V1, ['causative']);
  add('れば', 'る', SURFACE, V1, ['ba']);
  add('ろ', 'る', SURFACE, V1, ['imperative']);
  add('よ', 'る', SURFACE, V1, ['imperative']);
  add('よう', 'る', SURFACE, V1, ['volitional']);
  add('ちゃう', 'る', V5, V1, ['teshimau']);

  // する: 말 전체가 바뀐다. 勉強した처럼 앞에 명사가 붙어도 같은 규칙으로 푼다
  const suru = { whole: true };
  for (const [stem, ending, input, reason] of VERB_FORMS) {
    const head = stem === 'a' ? (ending === 'ず' ? 'せ' : 'し') : 'し';
    const tail = stem === 'te' ? 'て' : stem === 'ta' ? 'た' : '';
    add(head + tail + ending, 'する', input, VS, [reason], suru);
  }
  add('される', 'する', V1, VS, ['passive'], suru);
  add('させる', 'する', V1, VS, ['causative'], suru);
  add('すれば', 'する', SURFACE, VS, ['ba'], suru);
  add('しろ', 'する', SURFACE, VS, ['imperative'], suru);
  add('せよ', 'する', SURFACE, VS, ['imperative'], suru);
  add('しよう', 'する', SURFACE, VS, ['volitional'], suru);
  add('しちゃう', 'する', V5, VS, ['teshimau'], suru);
  add('し', 'する', SURFACE, VS, ['stem'], suru);
  // 勉強する → 勉強 (する가 붙는 명사). 이유는 따로 붙이지 않는다
  add('する', '', VS, VS_NOUN, []);

  // くる: 한자(来)는 어간이 그대로, 가나는 こ·き·く로 바뀐다
  for (const [dict, a, i, e, o] of [
    ['来る', '来', '来', '来', '来'],
    ['くる', 'こ', 'き', 'く', 'こ'],
  ] as const) {
    const kuru = { whole: true };
    const stems: Record<Stem, string> = { a, i, e, o, te: `${i}て`, ta: `${i}た` };
    for (const [stem, ending, input, reason] of VERB_FORMS) {
      add(stems[stem] + ending, dict, input, VK, [reason], kuru);
    }
    add(`${a}られる`, dict, V1, VK, ['passive'], kuru);
    add(`${a}れる`, dict, V1, VK, ['potential'], kuru);
    add(`${a}させる`, dict, V1, VK, ['causative'], kuru);
    add(`${e}れば`, dict, SURFACE, VK, ['ba'], kuru);
    add(`${o}い`, dict, SURFACE, VK, ['imperative'], kuru);
    add(`${o}よう`, dict, SURFACE, VK, ['volitional'], kuru);
    add(`${i}ちゃう`, dict, V5, VK, ['teshimau'], kuru);
  }

  // い형용사 (ない·たい도 이 규칙으로 푼다)
  add('かった', 'い', SURFACE, ADJ_I, ['past']);
  add('くない', 'い', ADJ_I, ADJ_I, ['negative']);
  add('くて', 'い', SURFACE | TE, ADJ_I, ['te']);
  add('く', 'い', SURFACE, ADJ_I, ['adverb']);
  add('ければ', 'い', SURFACE, ADJ_I, ['ba']);
  add('かったら', 'い', SURFACE, ADJ_I, ['tara']);
  add('かったり', 'い', SURFACE, ADJ_I, ['tari']);
  add('さ', 'い', SURFACE, ADJ_I, ['noun']);
  add('そう', 'い', SURFACE, ADJ_I, ['sou']);
  add('すぎる', 'い', V1, ADJ_I, ['sugiru']);
  add('かろう', 'い', SURFACE, ADJ_I, ['volitional']);

  // 계사 です·だ
  const copula = { whole: true };
  add('でした', 'です', SURFACE, COPULA, ['past'], copula);
  add('でしょう', 'です', SURFACE, COPULA, ['volitional'], copula);
  add('でして', 'です', SURFACE, COPULA, ['te'], copula);
  add('だった', 'だ', SURFACE, COPULA, ['past'], copula);
  add('だったら', 'だ', SURFACE, COPULA, ['tara'], copula);
  add('だろう', 'だ', SURFACE, COPULA, ['volitional'], copula);

  // ます형
  add('ました', 'ます', SURFACE, MASU, ['past']);
  add('ません', 'ます', SURFACE, MASU, ['negative']);
  add('ませんでした', 'ます', SURFACE, MASU, ['negative', 'past']);
  add('ましょう', 'ます', SURFACE, MASU, ['volitional']);
  add('まして', 'ます', SURFACE | TE, MASU, ['te']);

  // て형 보조 동사: ている(てる), ておく(とく), てしまう, てある
  for (const te of ['て', 'で'] as const) {
    add(`${te}いる`, te, V1, TE, ['progressive']);
    add(`${te}る`, te, V1, TE, ['progressive']);
    add(`${te}おく`, te, V5, TE, ['teoku']);
    add(`${te}しまう`, te, V5, TE, ['teshimau']);
    add(`${te}ある`, te, V5, TE, ['tearu']);
  }
  add('とく', 'て', V5, TE, ['teoku']);
  add('どく', 'で', V5, TE, ['teoku']);
  return rules;
}

const RULES = buildRules();
// 마지막 글자로 규칙을 찾아 매번 전체를 훑지 않는다
const RULES_BY_LAST_CHAR = new Map<string, Rule[]>();
for (const rule of RULES) {
  const last = rule.from.slice(-1);
  const list = RULES_BY_LAST_CHAR.get(last) ?? [];
  list.push(rule);
  RULES_BY_LAST_CHAR.set(last, list);
}

/** 활용을 되돌린 후보들. 첫 번째는 언제나 입력 그대로다 */
export function deinflect(word: string): Deinflection[] {
  const results: Deinflection[] = [{ text: word, type: ANY, reasons: [] }];
  const seen = new Set([`${word}\u0000${ANY}`]);
  for (let k = 0; k < results.length && results.length < MAX_RESULTS; k += 1) {
    const current = results[k]!;
    for (const rule of RULES_BY_LAST_CHAR.get(current.text.slice(-1)) ?? []) {
      if ((current.type & rule.in) === 0 || !current.text.endsWith(rule.from)) continue;
      const stem = current.text.slice(0, current.text.length - rule.from.length);
      if (stem === '' && !rule.whole) continue;
      const text = stem + rule.to;
      const key = `${text}\u0000${rule.out}`;
      if (text === '' || seen.has(key)) continue;
      seen.add(key);
      const quiet = rule.quietAfterChain && current.reasons.length > 0 && (current.type & TE) !== 0;
      results.push({
        text,
        type: rule.out,
        reasons: quiet ? current.reasons : [...rule.reasons, ...current.reasons],
      });
    }
  }
  return results;
}
