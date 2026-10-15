import { describe, expect, it } from 'vitest';
import type { AnalyzeRequest, Analysis, WorkerAnalyzeRequest } from './index';
import { fail, ok } from './index';

// 생성된 타입이 설계 문서(docs/system_design.md §3)의 모양과 맞는지 컴파일 단계에서 확인한다
const request: AnalyzeRequest = {
  source: 'nhk-easy',
  externalId: '20990101de00001',
  url: 'https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html',
  text: '図書館で本を借りる。',
  contentHash: 'sha256:' + '0'.repeat(64),
};

const workerRequest: WorkerAnalyzeRequest = { ...request, gloss: true };

const analysis: Analysis = {
  analysisId: 'an_0',
  tokens: [
    {
      i: 0,
      start: 0,
      end: 3,
      surface: '図書館',
      lemma: '図書館',
      reading: 'としょかん',
      pos: ['名詞', '普通名詞', '一般'],
      dictIds: [1],
      hanja: [{ char: '図', ko: ['도'] }],
      parts: [],
    },
  ],
  sentences: [{ s: 0, start: 0, end: 10 }],
  dict: { '1': { headwords: ['図書館'], readings: ['としょかん'], senses: [{ pos: ['n'], en: ['library'], ko: ['도서관'] }] } },
  gloss: null,
  glossStatus: 'disabled',
};

describe('generated contracts', () => {
  it('describe the analysis payload carried in the API envelope', () => {
    expect(ok(analysis).data.tokens[0]?.dictIds).toEqual([1]);
    expect(workerRequest.gloss).toBe(true);
  });

  it('share the error shape with the envelope helpers', () => {
    expect(fail('invalid_url', '허용하지 않는 기사 주소입니다').error.code).toBe('invalid_url');
  });
});
