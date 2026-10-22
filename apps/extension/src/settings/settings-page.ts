import { FURIGANA_MODES, type FuriganaMode } from '../furigana/mode';

export interface SettingsStores {
  furigana: { load(): Promise<FuriganaMode>; save(mode: FuriganaMode): Promise<void> };
  dictionary: { load(): Promise<boolean>; save(enabled: boolean): Promise<void> };
  /** 이미지 속 글자 읽기. 읽을 앱이 있는 Safari에서만 (없으면 항목을 그리지 않는다) */
  imageText?: { load(): Promise<boolean>; save(enabled: boolean): Promise<void> };
}

const FURIGANA_LABELS: Record<FuriganaMode, string> = {
  always: '항상',
  hover: '누를 때',
  never: '숨김',
};

function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function option(doc: Document, input: HTMLInputElement, text: string): HTMLLabelElement {
  const label = element(doc, 'label');
  label.append(input, doc.createTextNode(text));
  // label 안의 글자만 세도록 input은 글자가 없다
  return label;
}

/**
 * 설정 화면 (확장 팝업). 페이지에는 툴바를 띄우지 않고 여기서 바꾼다. 저장하면 열린 페이지들이
 * storage 변경으로 바로 반영한다 (furigana/controller.ts, page/page-lookup.ts).
 */
export async function renderSettings(container: HTMLElement, stores: SettingsStores): Promise<void> {
  const doc = container.ownerDocument;
  const [mode, enabled, imageText] = await Promise.all([
    stores.furigana.load().catch(() => 'always' as const),
    stores.dictionary.load().catch(() => true),
    stores.imageText?.load().catch(() => true) ?? false,
  ]);

  const furigana = element(doc, 'fieldset');
  furigana.append(element(doc, 'legend', 'ふりがな'));
  for (const value of FURIGANA_MODES) {
    const input = element(doc, 'input');
    input.type = 'radio';
    input.name = 'furigana';
    input.value = value;
    input.checked = value === mode;
    input.addEventListener('change', () => {
      if (input.checked) void stores.furigana.save(value);
    });
    furigana.append(option(doc, input, FURIGANA_LABELS[value]));
  }

  const dictionary = element(doc, 'fieldset');
  dictionary.append(element(doc, 'legend', '사전'));
  const toggle = element(doc, 'input');
  toggle.type = 'checkbox';
  toggle.name = 'dictionary';
  toggle.checked = enabled;
  toggle.addEventListener('change', () => void stores.dictionary.save(toggle.checked));
  dictionary.append(option(doc, toggle, '단어를 누르면 뜻 보기'));

  const imageStore = stores.imageText;
  if (imageStore) {
    const images = element(doc, 'input');
    images.type = 'checkbox';
    images.name = 'imageText';
    images.checked = imageText;
    images.addEventListener('change', () => void imageStore.save(images.checked));
    dictionary.append(option(doc, images, '이미지 속 글자도 읽기 (배터리를 더 씁니다)'));
  }

  container.append(furigana, dictionary);
}
