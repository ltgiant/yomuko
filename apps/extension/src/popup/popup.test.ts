import { afterEach, describe, expect, it, vi } from 'vitest';
import { POPUP_UI } from '../hit-test/hover';
import { rect } from '../hit-test/test-helpers';
import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import type { PopupModel } from './model';
import { type Popup, createPopup, renderPopupCard } from './popup';
import { GAP } from './position';

const CREDITS = 'https://yomuko.example/credits';

const base: PopupModel = {
  surface: '図書館',
  reading: 'としょかん',
  lemma: null,
  pos: '명사',
  hanjaReading: '도서관',
  hanja: [
    { char: '図', ko: '도' },
    { char: '書', ko: '서' },
    { char: '館', ko: '관' },
  ],
  context: null,
  contextStatus: 'disabled',
  entries: [
    {
      headword: '図書館',
      reading: 'としょかん',
      senses: [{ pos: '명사', text: '도서관', lang: 'ko' }],
    },
  ],
  parts: [
    { surface: '図書', reading: 'としょ' },
    { surface: '館', reading: 'かん' },
  ],
};

const text = (root: ParentNode, selector: string) =>
  root.querySelector(selector)?.textContent?.trim() ?? null;

const popups: Popup[] = [];

function popupAt(size = { width: 300, height: 200 }) {
  const popup = createPopup(document, {
    creditsUrl: CREDITS,
    measureSize: () => size,
    viewport: () => ({ width: 800, height: 600 }),
  });
  popups.push(popup);
  return popup;
}

afterEach(() => {
  popups.splice(0).forEach((popup) => popup.destroy());
  vi.restoreAllMocks();
});

describe('renderPopupCard', () => {
  it('shows the word with its reading, hanja and dictionary senses', () => {
    const card = renderPopupCard(document, base, { creditsUrl: CREDITS });

    expect(card.getAttribute('role')).toBe('group');
    expect(card.getAttribute('aria-label')).toBe('図書館 사전');
    expect(card.tabIndex).toBe(0); // 길면 스크롤하므로 키보드로 닿게
    expect(text(card, '.word')).toBe('図書館');
    expect(card.querySelector('.word')?.getAttribute('lang')).toBe('ja');
    expect(text(card, '.reading')).toBe('としょかん');
    expect(text(card, '.hanja')).toBe('도서관');
    expect(text(card, '.hanja-detail')).toBe('図 도 · 書 서 · 館 관');
    expect(card.querySelector('.hanja-detail [lang="ja"]')?.textContent).toBe('図');
    expect(text(card, '.meta')).toBe('명사');
    expect(text(card, '.senses li')).toBe('명사도서관');
    expect(text(card, '.parts')).toBe('구성図書(としょ) + 館(かん)');
  });

  it('marks English fallbacks and lists several entries', () => {
    const card = renderPopupCard(
      document,
      {
        ...base,
        entries: [
          { headword: '本', reading: 'ほん', senses: [{ pos: '명사', text: 'book', lang: 'en' }] },
          { headword: '元', reading: 'もと', senses: [{ pos: '', text: '근원', lang: 'ko' }] },
        ],
      },
      { creditsUrl: CREDITS },
    );

    const items = [...card.querySelectorAll('.entry')];
    expect(items).toHaveLength(2);
    expect(items[0]!.querySelector('.sense-text')?.getAttribute('lang')).toBe('en');
    expect(text(items[1]!, '.headword')).toBe('元');
    expect(items[1]!.querySelector('.sense-pos')).toBeNull();
  });

  it('shows the context meaning first when ready', () => {
    const card = renderPopupCard(
      document,
      { ...base, context: { meaning: '도서관', note: '공공시설' }, contextStatus: 'ready' },
      { creditsUrl: CREDITS },
    );

    expect(text(card, '.context .meaning')).toBe('도서관');
    expect(text(card, '.context .note')).toBe('공공시설');
  });

  it('says when the context meaning is still being written, without "no meaning"', () => {
    const card = renderPopupCard(
      document,
      { ...base, contextStatus: 'pending', entries: [] },
      { creditsUrl: CREDITS },
    );

    expect(text(card, '.context')).toBe('문맥 풀이 생성 중…');
    expect(card.querySelector('.empty')).toBeNull();
  });

  it('says so when there is no meaning at all and marks the lemma as Japanese', () => {
    const card = renderPopupCard(
      document,
      { ...base, entries: [], lemma: '借りる', parts: [], hanja: [] },
      { creditsUrl: CREDITS },
    );

    expect(text(card, '.empty')).toBe('뜻 없음');
    expect(text(card, '.meta')).toBe('명사 · 원형 借りる');
    expect(card.querySelector('.meta [lang="ja"]')?.textContent).toBe('借りる');
    expect(card.querySelector('.hanja, .hanja-detail, .parts')).toBeNull();
  });

  it('never interprets dictionary or model strings as HTML', () => {
    const payload = '<img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a>';
    const card = renderPopupCard(
      document,
      {
        surface: payload,
        reading: payload,
        lemma: payload,
        pos: payload,
        hanjaReading: payload,
        hanja: [{ char: payload, ko: payload }],
        context: { meaning: payload, note: payload },
        contextStatus: 'ready',
        entries: [
          { headword: payload, reading: payload, senses: [{ pos: payload, text: payload, lang: 'ko' }] },
        ],
        parts: [
          { surface: payload, reading: payload },
          { surface: payload, reading: payload },
        ],
      },
      { creditsUrl: CREDITS },
    );

    const tags = new Set([...card.querySelectorAll('*')].map((element) => element.localName));
    expect([...tags].sort()).toEqual(['a', 'footer', 'header', 'li', 'ol', 'p', 'span', 'ul']);
    expect(card.querySelectorAll('a')).toHaveLength(1);
    expect(card.querySelector('a')?.getAttribute('href')).toBe(CREDITS);
    expect(card.getAttribute('aria-label')).toBe(`${payload} 사전`);
  });

  it('leaves the credits to the about screen when there is no credits page (installed app)', () => {
    const card = renderPopupCard(document, base, { creditsUrl: null });

    expect(card.querySelector('footer')).toBeNull();
    expect(card.querySelector('a')).toBeNull();
  });

  it('credits JMdict with a link that opens safely', () => {
    const card = renderPopupCard(document, base, { creditsUrl: CREDITS });
    const link = card.querySelector('footer a')!;

    expect(link.textContent).toBe('JMdict · EDRDG · CC BY-SA 4.0');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('createPopup', () => {
  it('shows a card in a closed shadow root right under the word', () => {
    const popup = popupAt();

    popup.show(base, rect(100, 100, 40, 20));

    expect(popup.isOpen()).toBe(true);
    expect(popup.host.getAttribute(OVERLAY_ATTRIBUTE)).toBe(POPUP_UI);
    expect(popup.host.shadowRoot).toBeNull(); // 닫힌 root
    // 단어와 카드 사이 빈틈은 호스트의 투명 여백이 덮는다 (포인터가 지나가도 팝업 위로 본다)
    expect([popup.host.style.left, popup.host.style.top]).toEqual(['100px', '120px']);
    expect(popup.host.style.paddingTop).toBe(`${GAP}px`);
    expect(popup.host.style.paddingBottom).toBe('0px');
    expect(text(popup.root, '.word')).toBe('図書館');
  });

  it('puts the gap filler below the card when it flips above the word', () => {
    const popup = popupAt();

    popup.show(base, rect(100, 500, 40, 20));

    expect(popup.host.style.top).toBe(`${500 - GAP - 200}px`);
    expect(popup.host.style.paddingTop).toBe('0px');
    expect(popup.host.style.paddingBottom).toBe(`${GAP}px`);
  });

  it('updates the content in place, keeping position and scroll', () => {
    const popup = popupAt();
    popup.show(base, rect(100, 100, 40, 20));
    popup.root.querySelector<HTMLElement>('.card')!.scrollTop = 40;

    popup.update({ ...base, contextStatus: 'pending' });

    expect(popup.root.querySelectorAll('.card')).toHaveLength(1);
    expect(text(popup.root, '.context')).toBe('문맥 풀이 생성 중…');
    expect(popup.root.querySelector<HTMLElement>('.card')!.scrollTop).toBe(40);
    expect(popup.host.style.top).toBe('120px');
  });

  it('moves to a new anchor without rebuilding the card', () => {
    const popup = popupAt();
    popup.show(base, rect(100, 100, 40, 20));
    const card = popup.root.querySelector('.card');

    popup.move(rect(200, 50, 40, 20));

    expect([popup.host.style.left, popup.host.style.top]).toEqual(['200px', '70px']);
    expect(popup.root.querySelector('.card')).toBe(card);
  });

  it('replaces the card on each show and hides it', () => {
    const popup = popupAt();

    popup.show(base, rect(0, 0, 10, 10));
    popup.show({ ...base, surface: '本' }, rect(0, 0, 10, 10));
    expect(popup.root.querySelectorAll('.card')).toHaveLength(1);
    expect(text(popup.root, '.word')).toBe('本');

    popup.hide();
    expect(popup.isOpen()).toBe(false);
    expect(popup.host.hidden).toBe(true);
    popup.update(base); // 닫힌 동안의 갱신은 무시한다
    expect(popup.root.querySelector('.card')).toBeNull();
  });

  it('measures the card and the viewport from the page by default', () => {
    const popup = createPopup(document, { creditsUrl: CREDITS });
    popups.push(popup);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 300, 200));
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(600);

    popup.show(base, rect(700, 500, 40, 20));

    expect([popup.host.style.left, popup.host.style.top]).toEqual(['492px', '292px']);
  });

  it('refuses credits links that are not http(s)', () => {
    expect(() => createPopup(document, { creditsUrl: 'javascript:alert(1)' })).toThrow();
  });

  it('removes itself on destroy', () => {
    const popup = createPopup(document, { creditsUrl: CREDITS });

    popup.destroy();

    expect(popup.host.isConnected).toBe(false);
  });
});
