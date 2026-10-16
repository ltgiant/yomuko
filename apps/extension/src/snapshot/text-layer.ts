/**
 * 스냅샷 모드 (PRD §8): 스크린샷과 기기 안 OCR 결과를 받아 화면에 그린다. OCR한 줄마다 투명한 글자를
 * 같은 자리에 겹쳐 두면 웹 기사와 같은 텍스트 맵·분석·탭 팝업 코드를 그대로 쓸 수 있다
 * (PDF 뷰어의 글자층과 같은 방식).
 */

/** OCR 한 줄. 좌표는 이미지 픽셀, 왼쪽 위 기준 */
export interface OcrLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 앱(네이티브)이 넘겨주는 스냅샷 */
export interface SnapshotPayload {
  readonly imageUrl: string;
  readonly width: number;
  readonly height: number;
  readonly lines: readonly OcrLine[];
}

export interface RenderedSnapshot {
  readonly stage: HTMLElement;
  /** OCR 줄 요소 (텍스트 맵의 블록) */
  readonly lines: HTMLElement[];
}

const KANA_ONLY = /^[\u3041-\u30ff\s]+$/u;

/**
 * 후리가나 줄을 뺀다: 가나만 있고, 바로 아래의 더 큰(1.5배 이상) 줄과 가로로 겹치며 그 위에 붙어
 * 있는 줄. 남겨 두면 읽기 글자가 따로 탭되고 본문 분석에도 섞인다.
 */
export function dropFurigana(lines: readonly OcrLine[]): OcrLine[] {
  return lines.filter(
    (ruby) =>
      !KANA_ONLY.test(ruby.text) ||
      !lines.some((base) => {
        const gap = base.y - (ruby.y + ruby.height);
        const overlaps = ruby.x < base.x + base.width && base.x < ruby.x + ruby.width;
        return base !== ruby && base.height >= ruby.height * 1.5 && overlaps && gap > -ruby.height && gap < ruby.height;
      }),
  );
}

// 글자 높이는 OCR 상자 높이보다 조금 작다 (상자에 줄 간격 여유가 들어 있다)
const FONT_TO_BOX = 0.85;

/** 화면 폭에 맞춰 스크린샷과 투명 글자층을 그린다 (이전 스냅샷은 지운다) */
export function renderSnapshot(
  doc: Document,
  root: HTMLElement,
  payload: SnapshotPayload,
  { viewportWidth }: { viewportWidth: number },
): RenderedSnapshot {
  const scale = viewportWidth / payload.width;
  const px = (value: number) => `${Math.round(value * scale * 100) / 100}px`;

  const stage = doc.createElement('div');
  stage.className = 'stage';
  stage.style.width = px(payload.width);
  stage.style.height = px(payload.height);

  const image = doc.createElement('img');
  image.src = payload.imageUrl;
  image.alt = '';
  image.draggable = false;
  stage.append(image);

  const lines = payload.lines.map((ocr) => {
    const line = doc.createElement('div');
    line.className = 'line';
    line.lang = 'ja';
    line.textContent = ocr.text;
    line.style.left = px(ocr.x);
    line.style.top = px(ocr.y);
    line.style.height = px(ocr.height);
    line.style.lineHeight = px(ocr.height);
    line.style.fontSize = px(ocr.height * FONT_TO_BOX);
    line.dataset.boxWidth = String(ocr.width * scale);
    stage.append(line);
    return line;
  });

  root.replaceChildren(stage);
  return { stage, lines };
}

/**
 * 글꼴 폭이 원래 글자와 달라도 줄이 OCR 상자를 덮도록 가로로 늘이거나 줄인다.
 * measure는 늘이기 전 글자 폭 (기본은 실제 레이아웃).
 */
export function fitLines(
  lines: readonly HTMLElement[],
  measure: (line: HTMLElement) => number = (line) => line.getBoundingClientRect().width,
): void {
  for (const line of lines) {
    line.style.transform = '';
    const natural = measure(line);
    const target = Number(line.dataset.boxWidth);
    if (natural > 0 && target > 0) {
      line.style.transform = `scaleX(${Math.round((target / natural) * 1000) / 1000})`;
    }
  }
}
