/** Shared by the host reader and same-origin EPUB documents. */
export function pageKey(
  event: Pick<
    KeyboardEvent,
    'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'target'
  >,
): 'next' | 'prev' | undefined {
  const target = event.target as HTMLElement | null;
  if (
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    target?.closest?.(
      'input,textarea,select,button,a,[contenteditable="true"],dialog',
    )
  )
    return;
  if (
    event.key === 'ArrowRight' ||
    event.key === 'PageDown' ||
    (event.key === ' ' && !event.shiftKey)
  )
    return 'next';
  if (
    event.key === 'ArrowLeft' ||
    event.key === 'PageUp' ||
    (event.key === ' ' && event.shiftKey)
  )
    return 'prev';
}
