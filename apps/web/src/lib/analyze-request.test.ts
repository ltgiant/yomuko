import { describe, expect, it } from 'vitest';
import { ANALYSIS_ID, parseAnalyzeRequest } from './analyze-request';

const valid = {
  source: 'nhk-easy',
  externalId: '20990101de00001',
  url: 'https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html',
  text: '本文',
  contentHash: `sha256:${'a'.repeat(64)}`,
};

describe('parseAnalyzeRequest', () => {
  it('accepts a well-formed request', () => {
    expect(parseAnalyzeRequest(valid)).toEqual({ ok: true, data: valid });
  });

  it.each([
    ['unknown fields (gloss is decided here, not by the client)', { ...valid, gloss: true }],
    ['a missing field', { ...valid, text: undefined }],
    ['a non-string field', { ...valid, text: 1 }],
    ['an empty text', { ...valid, text: '' }],
    ['a too long text', { ...valid, text: 'あ'.repeat(20_001) }],
    ['a malformed hash', { ...valid, contentHash: 'md5:abc' }],
    ['a too long url', { ...valid, url: `https://news.web.nhk/${'a'.repeat(2048)}` }],
    ['a bad external id', { ...valid, externalId: '../x' }],
    ['not an object', 'text'],
  ])('rejects %s', (_, body) => {
    expect(parseAnalyzeRequest(body)).toMatchObject({ ok: false });
  });
});

describe('ANALYSIS_ID', () => {
  it('matches worker analysis ids only', () => {
    expect(ANALYSIS_ID.test(`an_${'0'.repeat(32)}`)).toBe(true);
    expect(ANALYSIS_ID.test('an_../../x')).toBe(false);
  });
});
