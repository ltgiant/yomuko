import { describe, expect, it } from 'vitest';
import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { FURIGANA_ATTRIBUTE, applyFuriganaMode } from './style';

function freshDocument(): Document {
  return new DOMParser().parseFromString(
    '<!doctype html><html><head></head><body><ruby>漢字<rt>かんじ</rt></ruby></body></html>',
    'text/html',
  );
}

describe('applyFuriganaMode', () => {
  it('marks the page with the mode and injects the stylesheet once', () => {
    const doc = freshDocument();

    applyFuriganaMode(doc, 'hover');
    applyFuriganaMode(doc, 'never');

    expect(doc.documentElement.getAttribute(FURIGANA_ATTRIBUTE)).toBe('never');
    const styles = doc.querySelectorAll(`style[${OVERLAY_ATTRIBUTE}]`);
    expect(styles).toHaveLength(1);
    expect(styles[0]!.textContent).toContain(`[${FURIGANA_ATTRIBUTE}='never'] rt`);
  });

  it('overrides the page own ruby toggle in every mode', () => {
    const doc = freshDocument();
    applyFuriganaMode(doc, 'always');

    const css = doc.querySelector(`style[${OVERLAY_ATTRIBUTE}]`)!.textContent ?? '';
    for (const mode of ['always', 'hover', 'never']) {
      expect(css).toMatch(new RegExp(`\\[${FURIGANA_ATTRIBUTE}='${mode}'\\][^{]*\\{[^}]*!important`));
    }
  });

  it('works on documents without a head', () => {
    const doc = freshDocument();
    doc.head.remove();

    applyFuriganaMode(doc, 'never');

    expect(doc.documentElement.querySelector(`style[${OVERLAY_ATTRIBUTE}]`)).not.toBeNull();
  });

  it('removes everything when cleared', () => {
    const doc = freshDocument();
    applyFuriganaMode(doc, 'hover');

    applyFuriganaMode(doc, null);

    expect(doc.documentElement.hasAttribute(FURIGANA_ATTRIBUTE)).toBe(false);
    expect(doc.querySelector(`style[${OVERLAY_ATTRIBUTE}]`)).toBeNull();
  });
});
