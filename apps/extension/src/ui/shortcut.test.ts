import { describe, expect, it } from 'vitest';
import { isShortcut } from './shortcut';

/** 실제 브라우저처럼 리스너 안에서 판정한다 (dispatch가 끝나면 composedPath가 비어 있다) */
function press(target: EventTarget, init: KeyboardEventInit = {}): boolean {
  let result: boolean | undefined;
  const listener = (event: Event) => {
    result = isShortcut(event as KeyboardEvent, 'f');
  };
  document.addEventListener('keydown', listener);
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', bubbles: true, composed: true, cancelable: true, ...init }),
  );
  document.removeEventListener('keydown', listener);
  return result!;
}

describe('isShortcut', () => {
  it('works for other letters such as d, also in Korean IME', () => {
    let result: boolean[] = [];
    const listener = (event: Event) => result.push(isShortcut(event as KeyboardEvent, 'd'));
    document.addEventListener('keydown', listener);
    for (const init of [{ key: 'd', code: 'KeyD' }, { key: 'ㅇ', code: 'KeyD' }, { key: 'f', code: 'KeyF' }]) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true }));
    }
    document.removeEventListener('keydown', listener);

    expect(result).toEqual([true, true, false]);
    result = [];
  });

  it('accepts a plain f on the page', () => {
    expect(press(document.body)).toBe(true);
  });

  it('accepts f aimed at the document itself', () => {
    expect(press(document)).toBe(true);
  });

  it.each([
    ['caps lock', { key: 'F' }],
    ['Korean IME (2-beolsik)', { key: 'ㄹ' }],
    ['Japanese kana input', { key: 'は' }],
    ['IME on a non-editable page (Windows)', { key: 'Process' }],
    ['Dvorak f', { key: 'f', code: 'KeyY' }],
  ])('accepts the f key with %s', (_, init) => {
    expect(press(document.body, init)).toBe(true);
  });

  it.each([
    ['shift', { key: 'F', shiftKey: true }],
    ['ctrl', { ctrlKey: true }],
    ['meta', { metaKey: true }],
    ['alt', { altKey: true }],
    ['repeat', { repeat: true }],
    ['IME composition', { isComposing: true }],
    ['another key', { key: 'g', code: 'KeyG' }],
    ['another key in Korean IME', { key: 'ㅎ', code: 'KeyG' }],
    ['Dvorak u on the F position', { key: 'u', code: 'KeyF' }],
  ])('ignores %s', (_, init) => {
    expect(press(document.body, init)).toBe(false);
  });

  it('ignores keys the page already handled', () => {
    document.body.innerHTML = '<div id="player"></div>';
    const player = document.getElementById('player')!;
    player.addEventListener('keydown', (event) => event.preventDefault());

    expect(press(player)).toBe(false);
  });

  it.each([
    '<input>',
    '<textarea></textarea>',
    '<select></select>',
    '<div contenteditable="true"><span></span></div>',
    '<div contenteditable=""><span></span></div>',
  ])('ignores typing in %s', (html) => {
    document.body.innerHTML = html;
    const target = document.body.querySelector('span') ?? document.body.firstElementChild!;

    expect(press(target)).toBe(false);
  });

  it('still works in a contenteditable="FALSE" island', () => {
    document.body.innerHTML = '<div contenteditable="FALSE"><span>本文</span></div>';

    expect(press(document.body.querySelector('span')!)).toBe(true);
  });

  it('looks at the innermost target of an open shadow root, not the retargeted host', () => {
    document.body.innerHTML = '<yomuko-box></yomuko-box>';
    const host = document.body.firstElementChild!;
    const input = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('input'));
    const event = {
      key: 'f',
      code: 'KeyF',
      target: host,
      composedPath: () => [input, host, document.body],
    } as unknown as KeyboardEvent;

    expect(isShortcut(event, 'f')).toBe(false);
  });
});
