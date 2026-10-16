/**
 * 스냅샷 모드 (PRD §8): 스크린샷과 기기 안 OCR 결과를 받아 화면에 그린다. OCR한 줄마다 투명한 글자를
 * 같은 자리에 겹쳐 두면 웹 기사와 같은 텍스트 맵·분석·탭 팝업 코드를 그대로 쓸 수 있다
 * (PDF 뷰어의 글자층과 같은 방식). 한 문단의 줄은 한 블록으로 묶어 줄바꿈된 말도 이어서 분석한다.
 */

/** OCR 글자 하나의 상자 (이미지 픽셀). 공백 등 상자가 없으면 폭·높이가 0이다 */
export interface OcrChar {
  readonly t: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** OCR 한 줄. 좌표는 이미지 픽셀, 왼쪽 위 기준 */
export interface OcrLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** 글자별 상자. 있으면 글자마다 그 자리에 놓아 숫자·영문이 섞인 줄도 위치가 맞는다 */
  readonly chars?: readonly OcrChar[];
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
  /** 자리에 놓인 글자 요소 (글자별 상자가 있으면 글자, 없으면 줄 전체). fitLines 대상 */
  readonly pieces: HTMLElement[];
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
  const pieces: HTMLElement[] = [];
  /** 줄 두께 방향은 줄에 맞추고, 쓰기 방향은 start·extent에 놓는 글자 요소 */
  const place = (ocr: OcrLine, text: string, start: number, extent: number, classes: string) => {
    const vertical = isVertical(ocr);
    const size = thickness(ocr);
    const span = doc.createElement('span');
    span.className = vertical ? `${classes} piece vertical` : `${classes} piece`;
    span.textContent = text;
    span.style.left = px(vertical ? ocr.x : start);
    span.style.top = px(vertical ? start : ocr.y);
    span.style[vertical ? 'width' : 'height'] = px(size);
    span.style.lineHeight = px(size);
    span.style.fontSize = px(size * FONT_TO_BOX);
    span.dataset.extent = String(Math.round(extent * scale * 100) / 100);
    pieces.push(span);
    return span;
  };

  const paragraphs = groupParagraphs(payload.lines).map((group) => {
    const paragraph = doc.createElement('div');
    paragraph.className = 'paragraph';
    paragraph.lang = 'ja';
    for (const ocr of group) {
      const vertical = isVertical(ocr);
      const chars = ocr.chars?.map((c) => c.t).join('') === ocr.text ? ocr.chars! : null;
      if (chars === null) {
        const start = vertical ? ocr.y : ocr.x;
        const line = place(ocr, ocr.text, start, vertical ? ocr.height : ocr.width, 'line');
        paragraph.append(line);
        lines.push(line);
        continue;
      }
      // 글자마다 자기 상자에. 상자가 없는 글자(공백)는 앞 글자 끝에서 다음 상자까지
      const line = doc.createElement('span');
      line.className = 'line';
      const lineEnd = vertical ? ocr.y + ocr.height : ocr.x + ocr.width;
      let cursor = vertical ? ocr.y : ocr.x;
      chars.forEach((char, k) => {
        const boxed = char.width > 0 && char.height > 0;
        const next = chars.slice(k + 1).find((c) => c.width > 0 && c.height > 0);
        const start = boxed ? (vertical ? char.y : char.x) : cursor;
        const end = boxed
          ? vertical
            ? char.y + char.height
            : char.x + char.width
          : next
            ? vertical
              ? next.y
              : next.x
            : lineEnd;
        line.append(place(ocr, char.t, start, Math.max(0, end - start), 'char'));
        cursor = end;
      });
      paragraph.append(line);
      lines.push(line);
    }
    stage.append(paragraph);
    return paragraph;
  });

  root.replaceChildren(stage);
  return { stage, paragraphs, lines, pieces };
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
