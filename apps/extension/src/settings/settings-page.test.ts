import { describe, expect, it, vi } from 'vitest';
import { renderSettings } from './settings-page';

function store<T>(value: T) {
  return { load: vi.fn(async () => value), save: vi.fn(async (_next: T) => {}) };
}

describe('renderSettings', () => {
  it('shows the saved furigana mode and dictionary switch', async () => {
    const container = document.createElement('div');

    await renderSettings(container, {
      furigana: store('hover' as const),
      dictionary: store(false),
    });

    const checked = container.querySelector<HTMLInputElement>('input[name="furigana"]:checked');
    expect(checked?.value).toBe('hover');
    expect(container.querySelector<HTMLInputElement>('input[name="dictionary"]')!.checked).toBe(false);
    expect([...container.querySelectorAll('label')].map((label) => label.textContent)).toEqual([
      '항상',
      '누를 때',
      '숨김',
      '단어를 누르면 뜻 보기',
    ]);
  });

  it('saves a change right away', async () => {
    const container = document.createElement('div');
    const furigana = store('always' as const);
    const dictionary = store(true);
    await renderSettings(container, { furigana, dictionary });

    const never = container.querySelector<HTMLInputElement>('input[value="never"]')!;
    never.checked = true;
    never.dispatchEvent(new Event('change', { bubbles: true }));
    const enabled = container.querySelector<HTMLInputElement>('input[name="dictionary"]')!;
    enabled.checked = false;
    enabled.dispatchEvent(new Event('change', { bubbles: true }));

    expect(furigana.save).toHaveBeenCalledWith('never');
    expect(dictionary.save).toHaveBeenCalledWith(false);
  });
});
