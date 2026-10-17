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
      imageText: store(false),
    });

    const checked = container.querySelector<HTMLInputElement>('input[name="furigana"]:checked');
    expect(checked?.value).toBe('hover');
    expect(container.querySelector<HTMLInputElement>('input[name="dictionary"]')!.checked).toBe(false);
    expect([...container.querySelectorAll('label')].map((label) => label.textContent)).toEqual([
      '항상',
      '누를 때',
      '숨김',
      '단어를 누르면 뜻 보기',
      '이미지 속 글자도 읽기 (배터리를 더 씁니다)',
    ]);
    expect(container.querySelector<HTMLInputElement>('input[name="imageText"]')!.checked).toBe(false);
  });

  it('saves a change right away', async () => {
    const container = document.createElement('div');
    const furigana = store('always' as const);
    const dictionary = store(true);
    const imageText = store(true);
    await renderSettings(container, { furigana, dictionary, imageText });

    const never = container.querySelector<HTMLInputElement>('input[value="never"]')!;
    never.checked = true;
    never.dispatchEvent(new Event('change', { bubbles: true }));
    const enabled = container.querySelector<HTMLInputElement>('input[name="dictionary"]')!;
    enabled.checked = false;
    enabled.dispatchEvent(new Event('change', { bubbles: true }));

    expect(furigana.save).toHaveBeenCalledWith('never');
    expect(dictionary.save).toHaveBeenCalledWith(false);

    const images = container.querySelector<HTMLInputElement>('input[name="imageText"]')!;
    images.checked = false;
    images.dispatchEvent(new Event('change', { bubbles: true }));
    expect(imageText.save).toHaveBeenCalledWith(false);
  });

  it('leaves out image text where no app can read images', async () => {
    const container = document.createElement('div');

    await renderSettings(container, { furigana: store('always' as const), dictionary: store(true) });

    expect(container.querySelector('input[name="imageText"]')).toBeNull();
  });
});
