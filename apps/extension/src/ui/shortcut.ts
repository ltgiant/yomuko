const EDITABLE_TAGS = new Set(['input', 'textarea', 'select']);
const LATIN_LETTER = /^[a-z]$/i;

/** 글자를 입력하는 곳인지 (그 안에서는 단축키를 쓰지 않는다) */
function isEditable(target: EventTarget | undefined): boolean {
  if (!(target instanceof Element)) return false;
  if (EDITABLE_TAGS.has(target.localName)) return true;
  const editable = target.closest('[contenteditable]');
  return editable !== null && editable.getAttribute('contenteditable')?.toLowerCase() !== 'false';
}

/**
 * 지정한 글자 키인지. 라틴 문자 배열에서는 입력된 글자(key)로 보고(Dvorak 등 대응, CapsLock 허용),
 * 한글·가나 입력 상태처럼 글자가 라틴 문자가 아니면 물리 키 위치(code)로 본다.
 */
function isLetterKey(event: KeyboardEvent, letter: string): boolean {
  return LATIN_LETTER.test(event.key)
    ? event.key.toLowerCase() === letter
    : event.code === `Key${letter.toUpperCase()}`;
}

/**
 * 한 글자 단축키(`f` 후리가나, `d` 사전)인지. 수정키 조합, 키 반복, IME 조합 중, 페이지가 이미
 * 처리한 키, 입력창 안은 무시한다. 열린 Shadow DOM 안의 입력창도 걸러내도록 composedPath의 첫
 * 대상을 본다(닫힌 Shadow DOM 안은 브라우저가 알려 주지 않는다).
 */
export function isShortcut(event: KeyboardEvent, letter: string): boolean {
  if (!isLetterKey(event, letter) || event.repeat || event.isComposing) return false;
  if (event.defaultPrevented) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  return !isEditable(event.composedPath()[0] ?? event.target ?? undefined);
}
