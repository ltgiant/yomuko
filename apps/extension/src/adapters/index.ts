import { nhkEasy } from './nhk-easy';
import type { SourceAdapter } from './types';

export type { ArticleTarget, SourceAdapter } from './types';

export const ADAPTERS: readonly SourceAdapter[] = [nhkEasy];

/** URL이 기사 페이지인 매체의 어댑터. 없으면 null */
export function adapterFor(url: URL): SourceAdapter | null {
  return ADAPTERS.find((adapter) => adapter.articleId(url) !== null) ?? null;
}
