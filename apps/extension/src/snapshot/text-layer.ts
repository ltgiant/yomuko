/**
 * 스냅샷 모드 (PRD §8): 스크린샷과 기기 안 OCR 결과를 받아 화면에 그린다. OCR한 줄마다 투명한 글자를
 * 같은 자리에 겹쳐 두면 웹 기사와 같은 텍스트 맵·분석·탭 팝업 코드를 그대로 쓸 수 있다
 * (PDF 뷰어의 글자층과 같은 방식). 한 문단의 줄은 한 블록으로 묶어 줄바꿈된 말도 이어서 분석한다.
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
  /** 문단 요소 (텍스트 맵의 블록) */
  readonly paragraphs: HTMLElement[];
  /** OCR 줄 요소 (문서 순서) */
  readonly lines: HTMLElement[];
}

// 글자 크기는 OCR 상자 두께보다 조금 작다 (상자에 줄 간격 여유가 들어 있다)
const FONT_TO_BOX = 0.85;
const KANA_ONLY = /^[ぁ-ヿ\s]+$/u;

/** 세로쓰기 줄: 높이가 폭보다 확실히 크고 두 글자 이상 */
export function isVertical(line: OcrLine): boolean {
  return line.height > line.width * 1.5 && [...line.text].length >= 2;
}

/** 줄 두께 (가로쓰기는 높이, 세로쓰기는 폭) */
const thickness = (line: OcrLine) => (isVertical(line) ? line.width : line.height);

/**
 * 후리가나 줄을 뺀다: 가로쓰기에서 가나만 있고, 바로 아래의 더 큰(1.5배 이상) 줄과 가로로 겹치며
 * 그 위에 붙어 있는 줄. 남겨 두면 읽기 글자가 따로 탭되고 본문 분석에도 섞인다.
 */
export function dropFurigana(lines: readonly OcrLine[]): OcrLine[] {
  return lines.filter(
    (ruby) =>
      isVertical(ruby) ||
      ruby.width < ruby.height ||
      !KANA_ONLY.test(ruby.text) ||
      !lines.some((base) => {
        const gap = base.y - (ruby.y + ruby.height);
        const overlaps = ruby.x < base.x + base.width && base.x < ruby.x + ruby.width;
        return (
          base !== ruby &&
          !isVertical(base) &&
          base.height >= ruby.height * 1.5 &&
          overlaps &&
          gap > -ruby.height &&
          gap < ruby.height
        );
      }),
  );
}

/** 앞 줄 다음에 이어지는 줄인지 (같은 방향·비슷한 크기·좁은 줄 간격·같은 시작선) */
function continues(first: OcrLine, last: OcrLine, next: OcrLine): boolean {
  const size = thickness(last);
  const ratio = thickness(next) / size;
  if (ratio < 0.75 || ratio > 1.33) return false;
  const gap = isVertical(next)
    ? last.x - (next.x + next.width) // 오른쪽에서 왼쪽으로
    : next.y - (last.y + last.height);
  const start = isVertical(next) ? Math.abs(next.y - first.y) : Math.abs(next.x - first.x);
  return gap > -size * 0.5 && gap < size * 0.8 && start < size * 1.5;
}

/** OCR 줄을 문단으로 묶는다. 가로쓰기는 위→아래, 세로쓰기는 오른쪽→왼쪽 순서 */
export function groupParagraphs(lines: readonly OcrLine[]): OcrLine[][] {
  const group = (direction: OcrLine[], order: (a: OcrLine, b: OcrLine) => number): OcrLine[][] => {
    const paragraphs: OcrLine[][] = [];
    for (const line of [...direction].sort(order)) {
      const open = paragraphs.find((p) => continues(p[0]!, p[p.length - 1]!, line));
      if (open) open.push(line);
      else paragraphs.push([line]);
    }
    return paragraphs;
  };
  return [
    ...group(
      lines.filter((line) => !isVertical(line)),
      (a, b) => a.y - b.y || a.x - b.x,
    ),
    ...group(lines.filter(isVertical), (a, b) => b.x - a.x || a.y - b.y),
  ];
}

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

  const lines: HTMLElement[] = [];
  const paragraphs = groupParagraphs(payload.lines).map((group) => {
    const paragraph = doc.createElement('div');
    paragraph.className = 'paragraph';
    paragraph.lang = 'ja';
    for (const ocr of group) {
      const vertical = isVertical(ocr);
      const size = thickness(ocr);
      const span = doc.createElement('span');
      span.className = vertical ? 'line vertical' : 'line';
      span.textContent = ocr.text;
      span.style.left = px(ocr.x);
      span.style.top = px(ocr.y);
      span.style[vertical ? 'width' : 'height'] = px(size);
      span.style.lineHeight = px(size);
      span.style.fontSize = px(size * FONT_TO_BOX);
      span.dataset.extent = String((vertical ? ocr.height : ocr.width) * scale);
      paragraph.append(span);
      lines.push(span);
    }
    stage.append(paragraph);
    return paragraph;
  });

  root.replaceChildren(stage);
  return { stage, paragraphs, lines };
}

/**
 * 글꼴 폭이 원래 글자와 달라도 줄이 OCR 상자를 덮도록 쓰기 방향으로 늘이거나 줄인다.
 * measure는 늘이기 전 쓰기 방향 길이 (기본은 실제 레이아웃). 읽기를 모두 한 뒤 쓴다.
 */
export function fitLines(
  lines: readonly HTMLElement[],
  measure: (line: HTMLElement) => number = (line) => {
    const rect = line.getBoundingClientRect();
    return line.classList.contains('vertical') ? rect.height : rect.width;
  },
): void {
  for (const line of lines) line.style.transform = '';
  const natural = lines.map((line) => measure(line));
  lines.forEach((line, k) => {
    const target = Number(line.dataset.extent);
    if (natural[k]! > 0 && target > 0) {
      const axis = line.classList.contains('vertical') ? 'scaleY' : 'scaleX';
      line.style.transform = `${axis}(${Math.round((target / natural[k]!) * 1000) / 1000})`;
    }
  });
}
