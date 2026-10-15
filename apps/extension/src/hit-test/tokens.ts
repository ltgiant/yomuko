import type { Token } from '@yomuko/contracts';

// 팝업을 띄울 단어가 아닌 토큰 (워커 lookup의 _SKIP_POS와 같다)
const NON_WORD = new Set(['補助記号', '空白']);

export interface TokenIndex {
  /** 단어 토큰만, 시작 위치 순 */
  readonly words: readonly Token[];
}

export function indexTokens(tokens: readonly Token[]): TokenIndex {
  const words = tokens
    .filter((token) => token.pos.length > 0 && !NON_WORD.has(token.pos[0]!))
    .sort((a, b) => a.start - b.start);
  return { words };
}

/** 본문 오프셋을 덮는 단어 토큰 ([start, end)). 기호·공백이나 범위 밖이면 null */
export function tokenAt(index: TokenIndex, offset: number): Token | null {
  const { words } = index;
  let low = 0;
  let high = words.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const token = words[middle]!;
    if (offset < token.start) high = middle - 1;
    else if (offset >= token.end) low = middle + 1;
    else return token;
  }
  return null;
}
