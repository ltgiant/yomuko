import type { Analysis } from '@yomuko/contracts';
import type { FuriganaToolbar, ToolbarToggle } from '../furigana/toolbar';
import { type Highlighter, createHighlighter } from '../hit-test/highlight';
import { rangesFor } from '../hit-test/hit';
import type { TextMap } from '../text/text-map';
import { isShortcut } from '../ui/shortcut';
import {
  type SentenceGroup,
  type TranslationBlock,
  createTranslationBlock,
  createTranslationNotice,
  groupSentencesByBlock,
} from './blocks';

const SENTENCE_HIGHLIGHT = 'yomuko-sentence';
const SENTENCE_COLOR = 'rgba(26, 115, 232, 0.18)';
const FAILED_MESSAGE = '번역을 불러오지 못함';
const SIGNED_OUT_MESSAGE = '번역은 로그인 후 볼 수 있습니다.';

export interface TranslationOptions {
  doc: Document;
  map: TextMap;
  /** 토큰·문장은 바뀌지 않는다. setAnalysis로는 풀이(gloss)만 갱신된다 */
  analysis: Analysis;
  /** 무효화되면 블록·안내·하이라이트·툴바 버튼을 모두 없앤다 (넘겨받은 하이라이터도) */
  signal: AbortSignal;
  toolbar: FuriganaToolbar | null;
  /** 풀이 생성에 실패했을 때 [재시도] (분석 요청을 다시 보낸다, 3.7) */
  onRetry(): void;
  highlighter?: Highlighter;
  shadowMode?: ShadowRootMode;
}

export interface Translation {
  setAnalysis(next: Analysis): void;
}

/** 화면에 일부라도 보이는 첫 블록 (안내를 사용자가 보는 곳에 띄우려고) */
function firstVisible(groups: readonly SentenceGroup[]): Element | undefined {
  return groups.find((group) => group.element.getBoundingClientRect().bottom > 0)?.element;
}

/**
 * 한국어 번역 토글 (F3, task 3.6): `t` 키와 툴바 버튼으로 문단마다 접힌 번역 블록을 넣고 뺀다.
 * 원문 노드는 건드리지 않는다. 번역 문장에 포인터를 올리면 원문 문장을 칠한다.
 */
export function startTranslation({
  doc,
  map,
  analysis: initial,
  signal,
  toolbar,
  onRetry,
  highlighter: given,
  shadowMode,
}: TranslationOptions): Translation {
  let analysis = initial;
  if (signal.aborted) {
    given?.destroy();
    return { setAnalysis: (next) => void (analysis = next) };
  }

  let highlighter = given ?? null; // 처음 문장을 칠할 때 만든다
  const sentenceById = new Map(analysis.sentences.map((sentence) => [sentence.s, sentence]));
  const groups = groupSentencesByBlock(map, analysis.sentences);
  let on = false;
  let rendered: string | null = null; // 지금 그려진 상태 (같으면 다시 그리지 않는다)
  let blocks: { element: Element; block: TranslationBlock }[] = [];
  let notice: HTMLElement | null = null;
  let highlighted = false;

  const highlightSentence = (s: number | null): void => {
    const sentence = s === null ? undefined : sentenceById.get(s);
    if (sentence === undefined && !highlighted) return;
    highlighter ??= createHighlighter(doc, { name: SENTENCE_HIGHLIGHT, color: SENTENCE_COLOR });
    highlighted = sentence !== undefined;
    highlighter.show(sentence ? rangesFor(doc, map, sentence.start, sentence.end) : null);
  };
  const clear = (): void => {
    for (const { block } of blocks) block.host.remove();
    blocks = [];
    notice?.remove();
    notice = null;
    highlightSentence(null);
    rendered = null;
  };
  const stillShown = (): boolean =>
    blocks.every(({ block }) => block.host.isConnected) && (notice === null || notice.isConnected);

  const showNotice = (message: string, retry?: () => void): void => {
    notice = createTranslationNotice(doc, { message, onRetry: retry, shadowMode });
    const anchor = firstVisible(groups) ?? groups[0]?.element ?? map.roots[0];
    anchor?.after(notice);
    toolbar?.announce(message);
  };
  /** 화면 위쪽에 블록이 들어가도 읽던 곳이 밀리지 않게 한다 (Safari는 scroll anchoring이 없다) */
  const keepReadingPosition = (insert: () => void): void => {
    const anchor = groups.find((group) => group.element.getBoundingClientRect().top >= 0)?.element;
    const before = anchor?.getBoundingClientRect().top;
    insert();
    const shift = anchor && before !== undefined ? anchor.getBoundingClientRect().top - before : 0;
    if (shift !== 0) doc.defaultView?.scrollBy(0, shift);
  };
  const render = (): void => {
    const status = analysis.glossStatus;
    toggle?.setBusy(on && status === 'pending');
    if (!on) return;
    const translations = new Map(
      (analysis.gloss?.sentences ?? [])
        .filter((item) => item.translationKo.trim() !== '')
        .map((item) => [item.s, item.translationKo]),
    );
    const key = JSON.stringify([status, [...translations]]);
    if (key === rendered && stillShown()) return;
    const expanded = new Set(blocks.filter((b) => b.block.isExpanded()).map((b) => b.element));
    clear();
    rendered = key;
    if (status === 'failed') return showNotice(FAILED_MESSAGE, onRetry);
    if (status === 'disabled') return showNotice(SIGNED_OUT_MESSAGE);
    if (status !== 'ready') return toolbar?.announce('번역을 준비하고 있습니다');
    keepReadingPosition(() => {
      groups.forEach((group, k) => {
        if (!group.sentences.some((sentence) => translations.has(sentence.s))) return;
        const block = createTranslationBlock(doc, {
          sentences: group.sentences,
          translations,
          onHoverSentence: highlightSentence,
          label: `문단 ${k + 1} 번역`,
          shadowMode,
        });
        block.setExpanded(expanded.has(group.element));
        group.element.after(block.host);
        blocks.push({ element: group.element, block });
      });
    });
    toolbar?.announce(blocks.length > 0 ? '번역을 표시했습니다' : '표시할 번역이 없습니다');
  };
  const setOn = (next: boolean): void => {
    on = next;
    toggle?.setPressed(next);
    if (next) render();
    else {
      toggle?.setBusy(false);
      clear();
    }
  };

  const toggle: ToolbarToggle | null =
    toolbar?.addToggle({
      label: '번역',
      title: '문단별 한국어 번역 (t 키로 켜고 끄기)',
      shortcut: 't',
      pressed: false,
      onToggle: setOn,
    }) ?? null;
  doc.addEventListener(
    'keydown',
    (event) => {
      if (isShortcut(event, 't')) setOn(!on);
    },
    { signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      clear();
      toggle?.remove();
      highlighter?.destroy();
    },
    { once: true },
  );

  return {
    setAnalysis(next) {
      analysis = next;
      if (!signal.aborted) render();
    },
  };
}
