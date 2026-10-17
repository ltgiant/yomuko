import type { OcrLine, SnapshotPayload } from './text-layer';

/** 기기 안 OCR 결과 (이미지 픽셀 좌표). 스냅샷과 웹 이미지가 같은 모양을 쓴다 */
export interface OcrResult {
  readonly width: number;
  readonly height: number;
  readonly lines: readonly OcrLine[];
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function isBox(value: unknown): boolean {
  const box = value as Partial<OcrLine> | null;
  return isNumber(box?.x) && isNumber(box.y) && isNumber(box.width) && isNumber(box.height);
}

export function isOcrLine(value: unknown): value is OcrLine {
  const line = value as Partial<OcrLine> | null;
  return (
    typeof line?.text === 'string' &&
    isBox(line) &&
    (line.chars === undefined ||
      (Array.isArray(line.chars) &&
        line.chars.every((char) => typeof char?.t === 'string' && isBox(char))))
  );
}

/** 네이티브 OCR이 돌려준 값인지 (크기는 양수, 줄은 모두 올바른 모양) */
export function isOcrResult(value: unknown): value is OcrResult {
  const result = value as Partial<OcrResult> | null;
  return (
    isNumber(result?.width) &&
    result.width > 0 &&
    isNumber(result.height) &&
    result.height > 0 &&
    Array.isArray(result.lines) &&
    result.lines.every(isOcrLine)
  );
}

/** 앱이 보낸 값이 스냅샷인지. 이미지는 앱이 제공하는 주소(yomuko:)나 data URL만 받는다 */
export function isSnapshotPayload(value: unknown): value is SnapshotPayload {
  const payload = value as Partial<SnapshotPayload> | null;
  return (
    typeof payload?.imageUrl === 'string' &&
    /^(yomuko:|data:image\/)/.test(payload.imageUrl) &&
    isOcrResult(payload)
  );
}
