export const FURIGANA_MODES = ['always', 'hover', 'never'] as const;

export type FuriganaMode = (typeof FURIGANA_MODES)[number];

export const DEFAULT_FURIGANA_MODE: FuriganaMode = 'always';

const NEXT_MODE: Record<FuriganaMode, FuriganaMode> = {
  always: 'hover',
  hover: 'never',
  never: 'always',
};

export function nextFuriganaMode(mode: FuriganaMode): FuriganaMode {
  return NEXT_MODE[mode];
}

// storage 값은 신뢰하지 않는다: 알 수 없는 값이면 기본값으로 되돌린다.
export function parseFuriganaMode(value: unknown): FuriganaMode {
  return FURIGANA_MODES.find((mode) => mode === value) ?? DEFAULT_FURIGANA_MODE;
}
