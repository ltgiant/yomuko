import './style.css';
import { loadFuriganaMode, saveFuriganaMode } from '../../furigana/settings';
import { loadImageTextEnabled, saveImageTextEnabled } from '../../image-text/settings';
import { loadDictionaryEnabled, saveDictionaryEnabled } from '../../popup/settings';
import { renderSettings } from '../../settings/settings-page';

// 정보 화면 (Safari 메뉴의 YomuKo). EDRDG 라이선스: 앱은 메뉴에서 여는 별도 화면에 출처를 밝힌다
const SOURCES: readonly { name: string; detail: string; href: string }[] = [
  {
    name: 'JMdict',
    detail: 'Electronic Dictionary Research and Development Group (EDRDG), CC BY-SA 4.0',
    href: 'https://www.edrdg.org/edrdg/licence.html',
  },
  {
    name: 'JMdict-ko (한국어 뜻)',
    detail: 'JMdict 영어 뜻을 바탕으로 만든 2차 저작물, CC BY-SA 4.0',
    href: 'https://creativecommons.org/licenses/by-sa/4.0/deed.ko',
  },
  {
    name: '한자음',
    detail: 'Unicode Unihan Database (kHangul), Unicode License v3',
    href: 'https://www.unicode.org/license.txt',
  },
];

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

const app = document.querySelector<HTMLDivElement>('#app')!;
const list = element('ul');
for (const source of SOURCES) {
  const link = element('a', source.name);
  link.href = source.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const item = element('li');
  item.append(link, element('span', ` — ${source.detail}`));
  list.append(item);
}
const version = element('p');
version.className = 'version';
const settings = element('section');
app.append(
  element('h1', 'YomuKo'),
  element('p', '일본어가 있는 웹페이지에서 단어를 누르거나(휴대폰) 마우스를 올리면(컴퓨터) 뜻을 보여 줍니다. 링크 안의 단어는 한 번 누르면 뜻, 다시 누르면 이동합니다.'),
  settings,
  element('h2', '출처'),
  list,
  version,
);
void renderSettings(settings, {
  furigana: { load: loadFuriganaMode, save: saveFuriganaMode },
  dictionary: { load: loadDictionaryEnabled, save: saveDictionaryEnabled },
  // 이미지 속 글자는 앱의 Vision OCR이 있는 Safari에서만 읽는다
  imageText: import.meta.env.SAFARI ? { load: loadImageTextEnabled, save: saveImageTextEnabled } : undefined,
});

// 사전 판을 함께 보여준다 (사전 팩이 없거나 서버 분석 빌드면 생략)
fetch(browser.runtime.getURL('/dict/meta.json' as Parameters<typeof browser.runtime.getURL>[0]))
  .then((response) => (response.ok ? response.json() : null))
  .then((meta: { sourceVer?: unknown } | null) => {
    if (typeof meta?.sourceVer === 'string') version.textContent = `사전 판: JMdict ${meta.sourceVer}`;
  })
  .catch(() => {});
