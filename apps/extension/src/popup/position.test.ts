import { describe, expect, it } from 'vitest';
import { rect } from '../hit-test/test-helpers';
import { GAP, placePopup } from './position';

const viewport = { width: 800, height: 600 };
const size = { width: 300, height: 200 };

describe('placePopup', () => {
  it('puts the card below the word, aligned to its left edge', () => {
    expect(placePopup(rect(100, 100, 40, 20), size, viewport)).toEqual({
      left: 100,
      top: 120 + GAP,
      side: 'below',
    });
  });

  it('still fits below when the card ends exactly at the margin', () => {
    const anchor = rect(100, 600 - 8 - 200 - GAP - 20, 40, 20);

    expect(placePopup(anchor, size, viewport).side).toBe('below');
  });

  it('flips above the word when there is no room below', () => {
    expect(placePopup(rect(100, 500, 40, 20), size, viewport)).toEqual({
      left: 100,
      top: 500 - GAP - 200,
      side: 'above',
    });
  });

  it('keeps the card inside the viewport horizontally', () => {
    expect(placePopup(rect(700, 100, 40, 20), size, viewport).left).toBe(492);
    expect(placePopup(rect(-50, 100, 40, 20), size, viewport).left).toBe(8);
  });

  it('pins to the margin when the card is wider than the viewport', () => {
    expect(placePopup(rect(300, 100, 40, 20), { width: 900, height: 100 }, viewport).left).toBe(8);
  });

  it('pins to the bottom edge when it fits neither above nor below', () => {
    expect(placePopup(rect(100, 150, 40, 20), { width: 300, height: 560 }, viewport)).toEqual({
      left: 100,
      top: 32,
      side: 'pinned',
    });
  });
});
