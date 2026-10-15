export interface Size {
  readonly width: number;
  readonly height: number;
}

/** 단어와 카드 사이. 팝업은 이 빈틈을 투명 여백으로 덮어 포인터가 지나는 동안 열려 있게 한다 */
export const GAP = 8;
const MARGIN = 8; // 화면 가장자리와 카드 사이

export interface Placement {
  readonly left: number;
  /** 카드(여백 제외)의 위쪽 */
  readonly top: number;
  /** below: 단어 아래, above: 단어 위, pinned: 어느 쪽도 모자라 화면 안에 붙임 */
  readonly side: 'below' | 'above' | 'pinned';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * 팝업 카드의 화면 좌표(position: fixed). 단어 아래에 왼쪽을 맞춰 두고, 아래 공간이 모자라면 위로
 * 뒤집는다. 둘 다 모자라면 화면 안에 들어가도록 붙인다.
 */
export function placePopup(anchor: DOMRectReadOnly, size: Size, viewport: Size): Placement {
  const left = clamp(anchor.left, MARGIN, viewport.width - size.width - MARGIN);
  const below = anchor.bottom + GAP;
  if (below + size.height <= viewport.height - MARGIN) return { left, top: below, side: 'below' };
  const above = anchor.top - GAP - size.height;
  if (above >= MARGIN) return { left, top: above, side: 'above' };
  return {
    left,
    top: clamp(below, MARGIN, viewport.height - size.height - MARGIN),
    side: 'pinned',
  };
}
