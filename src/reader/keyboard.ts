export interface PageKeyOptions {
  volumeKeys?: boolean;
  invertVolumeKeys?: boolean;
  speechActive?: boolean;
  modalOpen?: boolean;
}

const INTERACTIVE_TARGET_SELECTOR =
  'input,textarea,select,button,a,[contenteditable="true"],dialog,[role="dialog"]';
const INPUT_FOCUS_SELECTOR =
  'input,textarea,select,[contenteditable="true"],dialog,[role="dialog"]';

function matchesSelector(node: unknown, selector: string): boolean {
  if (!node || typeof node !== 'object') return false;
  const el = node as { closest?: (s: string) => Element | null };
  return typeof el.closest === 'function' && Boolean(el.closest(selector));
}

export function pageKey(
  key: string | { key: string; target?: EventTarget | null },
  options?: PageKeyOptions,
): 'next' | 'prev' | null {
  if (options?.modalOpen) return null;
  if (
    typeof document !== 'undefined' &&
    document.querySelector('dialog[open]')
  ) {
    return null;
  }
  const target = typeof key === 'string' ? null : key.target;
  if (
    typeof document !== 'undefined' &&
    matchesSelector(document.activeElement, INPUT_FOCUS_SELECTOR)
  ) {
    return null;
  }
  const k = typeof key === 'string' ? key : key.key;

  const isVolDown = k === 'AudioVolumeDown' || k === 'VolumeDown';
  const isVolUp = k === 'AudioVolumeUp' || k === 'VolumeUp';
  if (isVolDown || isVolUp) {
    if (matchesSelector(target, INPUT_FOCUS_SELECTOR)) return null;
    if (options?.volumeKeys === false) return null;
    const speech =
      options?.speechActive ??
      (typeof document !== 'undefined' &&
        Boolean(document.querySelector('.speech-bar')));
    if (speech) return null;
    const invert = Boolean(options?.invertVolumeKeys);
    if (isVolDown) return invert ? 'prev' : 'next';
    return invert ? 'next' : 'prev';
  }

  if (matchesSelector(target, INTERACTIVE_TARGET_SELECTOR)) return null;
  if (['ArrowRight', 'PageDown', ' '].includes(k)) return 'next';
  if (['ArrowLeft', 'PageUp'].includes(k)) return 'prev';
  return null;
}

export function volumeKeyDirection(
  detail: unknown,
  options?: PageKeyOptions,
): 'next' | 'prev' | null {
  let raw = '';
  if (typeof detail === 'string') {
    raw = detail;
  } else if (detail && typeof detail === 'object') {
    const obj = detail as { direction?: unknown; key?: unknown };
    if (typeof obj.direction === 'string') raw = obj.direction;
    else if (typeof obj.key === 'string') raw = obj.key;
  }
  const normalized =
    raw === 'down' ? 'AudioVolumeDown' : raw === 'up' ? 'AudioVolumeUp' : raw;
  if (
    normalized !== 'AudioVolumeDown' &&
    normalized !== 'VolumeDown' &&
    normalized !== 'AudioVolumeUp' &&
    normalized !== 'VolumeUp'
  ) {
    return null;
  }
  return pageKey(normalized, options);
}
