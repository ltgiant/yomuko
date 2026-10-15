import type { Analysis, AnalyzeRequest, ApiEnvelope } from '@yomuko/contracts';

/** 단어장 저장 요청 (docs/system_design.md §3 단어장, 웹 API는 task 4.4) */
export interface VocabSaveRequest {
  /** 같은 저장을 두 번 보내도 서버가 한 번만 반영하도록 붙이는 멱등 키 (큐 항목 ID) */
  clientRequestId?: string;
  lemma: string;
  reading: string;
  dictId?: number;
  meaningKo: string;
  example: { text: string; url: string; analysisId: string; sentenceIndex: number };
}

export type ApiErrorKind =
  | 'auth'
  | 'permission'
  | 'invalid'
  | 'not_found'
  | 'too_large'
  | 'unavailable'
  | 'network'
  | 'server';

export interface ClientError {
  readonly kind: ApiErrorKind;
  readonly code: string;
  readonly message: string;
  /** 같은 요청을 나중에 다시 보내면 될 수 있는지 */
  readonly retryable: boolean;
  /**
   * 서버가 이 요청 자체를 거부했다(봉투가 있는 400·413·422). 다시 보내도 같으므로 버려도 된다.
   * 리다이렉트·HTML·404 등은 거부가 아니다 (단어 큐는 이때만 항목을 버린다)
   */
  readonly rejected: boolean;
  readonly retryAfterMs?: number;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ClientError };

export interface ApiClient {
  analyze(request: AnalyzeRequest): Promise<ApiResult<Analysis>>;
  getAnalysis(analysisId: string): Promise<ApiResult<Analysis>>;
  saveVocab(item: VocabSaveRequest): Promise<ApiResult<unknown>>;
}

export interface ApiClientOptions {
  /** 웹 앱(BFF) 출처 */
  baseUrl: string;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  /** 확장 토큰 (로그인하지 않았으면 null) */
  getToken?: () => Promise<string | null>;
  timeoutMs?: number;
}

const ANALYSIS_ID = /^an_[0-9a-f]{32}$/;
// Bearer 토큰 문자 (RFC 6750 b64token). 헤더 주입을 막는다
const TOKEN = /^[A-Za-z0-9._~+/-]+=*$/;
const TIMEOUT_MS = 15_000;

export function failure(
  kind: ApiErrorKind,
  code: string,
  message: string,
  { retryable, rejected = false, retryAfterMs }: { retryable: boolean; rejected?: boolean; retryAfterMs?: number },
): { ok: false; error: ClientError } {
  const error: ClientError = { kind, code, message, retryable, rejected };
  return { ok: false, error: retryAfterMs === undefined ? error : { ...error, retryAfterMs } };
}

function isEnvelope(value: unknown): value is ApiEnvelope<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as { success?: unknown }).success === 'boolean';
}

function kindOf(status: number): { kind: ApiErrorKind; retryable: boolean; rejected: boolean } {
  if (status === 401 || status === 403) return { kind: 'auth', retryable: false, rejected: false };
  if (status === 404) return { kind: 'not_found', retryable: false, rejected: false };
  if (status === 413) return { kind: 'too_large', retryable: false, rejected: true };
  if (status === 400 || status === 422) return { kind: 'invalid', retryable: false, rejected: true };
  if (status === 429 || status === 503) return { kind: 'unavailable', retryable: true, rejected: false };
  return { kind: 'server', retryable: status >= 500, rejected: false };
}

function retryAfterMs(response: Response): number | undefined {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
}

/**
 * 웹 앱 BFF API 클라이언트. 서비스 워커에서 쓴다(웹 출처 host 권한이 있으면 페이지 CORS를 받지 않는다.
 * Safari는 사용자가 사이트 접근을 허용해야 하며, 그 확인은 메시지 처리기가 한다). 쿠키는 보내지 않고
 * 확장 토큰만 쓴다.
 */
export function createApiClient({
  baseUrl,
  fetch = (url, init) => globalThis.fetch(url, init),
  getToken = async () => null,
  timeoutMs = TIMEOUT_MS,
}: ApiClientOptions): ApiClient {
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' && base.protocol !== 'http:') {
    throw new Error(`API base URL must be http(s): ${baseUrl}`);
  }
  const origin = base.origin;

  async function request<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
    let init: RequestInit;
    try {
      const headers = new Headers({ accept: 'application/json' });
      if (body !== undefined) headers.set('content-type', 'application/json');
      const token = await getToken();
      if (token !== null) {
        if (!TOKEN.test(token)) throw new Error('malformed extension token');
        headers.set('authorization', `Bearer ${token}`);
      }
      init = {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        // 로그인 페이지 등으로 돌려보내면 따라가지 않고 인증 문제로 본다
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      };
    } catch (error) {
      console.warn('[YomuKo] 요청을 준비하지 못했습니다', error);
      return failure('server', 'client_error', '요청을 준비하지 못했습니다', { retryable: true });
    }
    let response: Response;
    try {
      response = await fetch(`${origin}${path}`, init);
    } catch {
      return failure('network', 'network', '서버에 연결하지 못했습니다', { retryable: true });
    }
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      return failure('auth', 'redirected', '다시 로그인해야 합니다', { retryable: false });
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!isEnvelope(payload)) {
      // 프록시 오류 페이지 등: 요청을 거부한 것이 아니다
      return failure('server', 'bad_response', '서버 응답을 읽지 못했습니다', { retryable: true });
    }
    if (response.ok && payload.success) return { ok: true, data: payload.data as T };
    const { kind, retryable, rejected } = kindOf(response.ok ? 500 : response.status);
    const error = payload.success ? null : payload.error;
    return failure(kind, error?.code ?? 'error', error?.message ?? '요청이 실패했습니다', {
      retryable,
      rejected,
      retryAfterMs: retryAfterMs(response),
    });
  }

  return {
    analyze: (body) => request('POST', '/api/analyze', body),
    async getAnalysis(analysisId) {
      if (!ANALYSIS_ID.test(analysisId)) {
        return failure('invalid', 'invalid_analysis_id', '분석 ID 형식이 올바르지 않습니다', {
          retryable: false,
        });
      }
      return request('GET', `/api/analyze/${analysisId}`);
    },
    saveVocab: (item) => request('POST', '/api/vocab', item),
  };
}
