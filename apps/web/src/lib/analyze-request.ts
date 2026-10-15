import { z } from 'zod';

/** 워커 분석 ID (services/worker app.py와 같은 형식) */
export const ANALYSIS_ID = /^an_[0-9a-f]{32}$/;

// @yomuko/contracts의 AnalyzeRequest와 같은 필드·길이. 형식의 최종 검증(매체별 URL·해시 재계산)은
// 워커가 한다. 모르는 필드는 거부한다: 풀이(gloss) 여부는 클라이언트가 아니라 BFF가 정한다
// 짝 없는 서로게이트 (워커가 해시를 만들 수 없어 거부한다. 앞단에서 거른다)
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const analyzeRequestSchema = z.strictObject({
  source: z.string().min(1).max(32),
  externalId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  url: z.string().min(1).max(2048),
  text: z
    .string()
    .min(1)
    .max(20_000)
    .refine((text) => !LONE_SURROGATE.test(text)),
  contentHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});

export type AnalyzeRequestBody = z.infer<typeof analyzeRequestSchema>;

export function parseAnalyzeRequest(
  value: unknown,
): { ok: true; data: AnalyzeRequestBody } | { ok: false } {
  const result = analyzeRequestSchema.safeParse(value);
  return result.success ? { ok: true, data: result.data } : { ok: false };
}

/** 비로그인 응답에는 풀이가 없어야 한다 (워커 버그·잘못된 WORKER_URL 대비) */
export function isAnonymousAnalysis(data: unknown): boolean {
  const analysis = data as { gloss?: unknown; glossStatus?: unknown } | null;
  return analysis?.gloss === null && analysis.glossStatus === 'disabled';
}
