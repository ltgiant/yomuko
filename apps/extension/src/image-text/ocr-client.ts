import type { Messenger } from '../analysis/messenger';
import { type OcrResult, isOcrResult } from '../snapshot/payload';
import { OCR_APP_FAILED } from './native-ocr';

/** 이미지 읽기 실패. code가 OCR_APP_FAILED면 앱이 없거나 고장이다 (이미지 하나의 문제가 아니다) */
export class ImageOcrError extends Error {
  override readonly name = 'ImageOcrError';

  constructor(readonly code: string) {
    super(code);
  }
}

/** 앱이 없거나 고장이라 실패했는지 (잇달아 이러면 잠시 쉰다) */
export function isAppFailure(error: unknown): boolean {
  return error instanceof ImageOcrError && error.code === OCR_APP_FAILED;
}

/** 콘텐츠 스크립트 → 서비스 워커의 이미지 OCR. 읽을 이미지가 아니면 null, 실패는 예외(다시 시도) */
export function imageOcr(send: Messenger): (url: string) => Promise<OcrResult | null> {
  return async (url) => {
    const result = await send({ type: 'yomuko:ocrImage', url });
    if (!result.ok) throw new ImageOcrError(result.error.code);
    return isOcrResult(result.data) ? result.data : null;
  };
}
