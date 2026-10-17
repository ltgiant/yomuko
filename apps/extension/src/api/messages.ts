import type { Analysis, AnalyzeRequest } from '@yomuko/contracts';
import { NativeOcrError, OCR_APP_FAILED } from '../image-text/native-ocr';
import type { OcrResult } from '../snapshot/payload';
import { type ApiClient, type ApiResult, type VocabSaveRequest, failure } from './client';
import type { VocabQueue } from './vocab-queue';

/** content script → 서비스 워커 메시지 */
export type ExtensionMessage =
  | { type: 'yomuko:analyze'; request: AnalyzeRequest }
  | { type: 'yomuko:getAnalysis'; analysisId: string }
  /** 서버 없이 확장 안의 사전으로 분석한다 (ADR-9) */
  | { type: 'yomuko:analyzeLocal'; text: string }
  /** 페이지 이미지 속 글자를 기기 안 OCR로 읽는다 */
  | { type: 'yomuko:ocrImage'; url: string }
  | { type: 'yomuko:saveVocab'; item: VocabSaveRequest };

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null;
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max;
const isIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

const ANALYZE_FIELDS = ['source', 'externalId', 'url', 'text', 'contentHash'] as const;
/** 본문 길이 상한 (analysis/session.ts MAX_TEXT_LENGTH, 워커와 같다) */
const MAX_LOCAL_TEXT = 20_000;

function isVocabItem(item: unknown): item is VocabSaveRequest {
  if (!isObject(item) || !isObject(item.example)) return false;
  const { example } = item;
  return (
    isText(item.lemma, 100) &&
    isText(item.reading, 100) &&
    isText(item.meaningKo, 500) &&
    (item.dictId === undefined || isIndex(item.dictId)) &&
    isText(example.text, 2000) &&
    isText(example.url, 2048) &&
    isText(example.analysisId, 64) &&
    isIndex(example.sentenceIndex)
  );
}

/** 이 처리기가 맡는 메시지인지 (형식이 틀린 메시지와 다른 리스너의 메시지는 아니다) */
export function isExtensionMessage(value: unknown): value is ExtensionMessage {
  if (!isObject(value)) return false;
  switch (value.type) {
    case 'yomuko:analyze':
      return isObject(value.request) && ANALYZE_FIELDS.every((field) => typeof (value.request as Fields)[field] === 'string');
    case 'yomuko:getAnalysis':
      return typeof value.analysisId === 'string';
    case 'yomuko:analyzeLocal':
      return isText(value.text, MAX_LOCAL_TEXT);
    case 'yomuko:ocrImage':
      return isText(value.url, 4096) && /^https?:\/\//i.test(value.url);
    case 'yomuko:saveVocab':
      return isVocabItem(value.item);
    default:
      return false;
  }
}

export interface MessageDeps {
  client: ApiClient;
  queue: VocabQueue;
  /** 웹 앱 출처에 접근할 수 있는지. Safari는 사용자가 사이트별로 허용해야 한다 */
  hasHostPermission(): Promise<boolean>;
  /** 확장에 든 사전 팩으로 본문을 분석한다 */
  analyzeLocally(text: string): Promise<Analysis>;
  /** 이미지 속 글자 (읽을 이미지가 아니면 null). pageUrl은 이미지를 요청한 페이지(프레임) 주소 */
  ocrImage(url: string, pageUrl: string | null): Promise<OcrResult | null>;
}

const NO_PERMISSION = failure(
  'permission',
  'host_permission',
  '확장 설정에서 YomuKo 웹 앱 접근을 허용해 주세요',
  { retryable: true },
);

/** 메시지를 보낸 곳 (확장 런타임이 채운다. 페이지가 꾸밀 수 없다) */
export interface MessageSender {
  id?: string;
  /** 보낸 프레임의 주소 */
  url?: string;
  tab?: { url?: string };
}

/** 서비스 워커의 메시지 처리. 언제나 ApiResult로 답한다 (예외를 content script로 넘기지 않는다) */
export async function handleMessage(
  message: ExtensionMessage,
  { client, queue, hasHostPermission, analyzeLocally, ocrImage }: MessageDeps,
  sender: MessageSender = {},
): Promise<ApiResult<unknown>> {
  // 권한 확인 자체가 실패하면(브라우저가 패턴을 받지 않는 등) 요청을 막지 않고 시도한다
  const permitted = (): Promise<boolean> =>
    hasHostPermission().catch((error: unknown) => {
      console.warn('[YomuKo] 사이트 접근 권한을 확인하지 못했습니다', error);
      return true;
    });
  try {
    switch (message.type) {
      case 'yomuko:analyze': {
        if (!(await permitted())) return NO_PERMISSION;
        // 다섯 필드만 다시 조립한다. gloss 여부는 BFF가 로그인 상태로 정한다
        const { source, externalId, url, text, contentHash } = message.request;
        return await client.analyze({ source, externalId, url, text, contentHash });
      }
      case 'yomuko:getAnalysis':
        if (!(await permitted())) return NO_PERMISSION;
        return await client.getAnalysis(message.analysisId);
      case 'yomuko:analyzeLocal':
        try {
          return { ok: true, data: await analyzeLocally(message.text) };
        } catch (error) {
          console.error('[YomuKo] 사전 팩을 읽지 못했습니다', error);
          return failure('server', 'dictionary_unavailable', '사전을 읽지 못했습니다', {
            retryable: true,
          });
        }
      case 'yomuko:ocrImage':
        try {
          return { ok: true, data: await ocrImage(message.url, sender.url ?? sender.tab?.url ?? null) };
        } catch (error) {
          console.warn('[YomuKo] 이미지 글자를 읽지 못했습니다', error);
          // 앱이 없거나 고장인 것과 이미지 하나를 못 받은 것을 나눈다 (앞의 것이면 콘텐츠 스크립트가 잠시 쉰다)
          const code = error instanceof NativeOcrError ? OCR_APP_FAILED : 'ocr_failed';
          return failure('unavailable', code, '이미지 글자를 읽지 못했습니다', { retryable: true });
        }
      case 'yomuko:saveVocab':
        // 큐에 넣는 즉시 답한다. 전송은 큐가 뒤에서 한다
        return { ok: true, data: await queue.enqueue(message.item) };
    }
  } catch (error) {
    console.error('[YomuKo] 메시지 처리 중 오류', error);
    return failure('server', 'internal_error', '확장 내부 오류가 났습니다', { retryable: true });
  }
}

type SendResponse = (response: ApiResult<unknown>) => void;

/**
 * runtime.onMessage 리스너. 우리 확장(content script)의 우리 메시지에만 답한다. Chrome은 리스너가
 * 돌려준 Promise를 응답으로 쓰지 않으므로 sendResponse로 답하고 true를 돌려 채널을 열어 둔다.
 */
export function createMessageListener(deps: MessageDeps, extensionId: string) {
  return (message: unknown, sender: MessageSender, sendResponse: SendResponse): true | undefined => {
    if (sender.id !== extensionId || !isExtensionMessage(message)) return undefined;
    void handleMessage(message, deps, sender).then(sendResponse);
    return true;
  };
}
