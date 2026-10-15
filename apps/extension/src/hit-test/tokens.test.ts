import { describe, expect, it } from 'vitest';
import { fixtureAnalysis, word } from './test-helpers';
import { indexTokens, tokenAt } from './tokens';

const index = indexTokens(fixtureAnalysis.tokens);

describe('tokenAt', () => {
  it('finds the word token covering an offset', () => {
    const library = fixtureAnalysis.tokens.find((t) => t.surface === '図書館')!;

    expect(tokenAt(index, library.start)?.surface).toBe('図書館');
    expect(tokenAt(index, library.end - 1)?.i).toBe(library.i);
  });

  it('treats token ends as exclusive', () => {
    const first = fixtureAnalysis.tokens[0]!;
    const next = fixtureAnalysis.tokens[1]!;

    expect(tokenAt(index, first.end)?.i).toBe(next.i);
  });

  it('skips punctuation, whitespace and tokens without a part of speech', () => {
    const comma = fixtureAnalysis.tokens.find((t) => t.surface === '、')!;
    const bare = indexTokens([{ ...word(0, 0, '謎'), pos: [] }]);

    expect(tokenAt(index, comma.start)).toBeNull();
    expect(tokenAt(bare, 0)).toBeNull();
  });

  it('returns null outside the text', () => {
    const last = fixtureAnalysis.tokens.at(-1)!;

    expect(tokenAt(index, -1)).toBeNull();
    expect(tokenAt(index, last.end + 10)).toBeNull();
  });

  it('sorts tokens by position regardless of input order', () => {
    const shuffled = indexTokens([...fixtureAnalysis.tokens].reverse());

    expect(tokenAt(shuffled, 0)?.surface).toBe(fixtureAnalysis.tokens[0]!.surface);
  });
});
