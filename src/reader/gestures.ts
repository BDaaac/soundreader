/** Forward gestures from EPUB's isolated document without blocking selection or links. */
export function bindReadingGestures(
  surface: Document | HTMLElement,
  host: HTMLElement,
) {
  let start: { x: number; y: number; time: number } | undefined;
  const down = (event: Event) => {
    const e = event as PointerEvent;
    if (
      e.button !== 0 ||
      (e.target as Element).closest('a,button,input,select,textarea')
    )
      return;
    start = { x: e.clientX, y: e.clientY, time: Date.now() };
  };
  const up = (event: Event) => {
    const e = event as PointerEvent;
    const first = start;
    start = undefined;
    const isDoc = surface.nodeType === 9;
    const doc = (isDoc ? surface : surface.ownerDocument) as Document;
    if (
      !first ||
      doc.getSelection()?.toString() ||
      Date.now() - first.time > 500
    )
      return;
    const dx = e.clientX - first.x,
      dy = e.clientY - first.y;
    if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx)) return;
    const width = host.clientWidth;
    const frameLeft = isDoc
      ? (doc.defaultView?.frameElement?.getBoundingClientRect().left ?? 0)
      : 0;
    const x = e.clientX + frameLeft - host.getBoundingClientRect().left;
    const action =
      Math.abs(dx) > 48
        ? dx < 0
          ? 'next'
          : 'prev'
        : x < width * 0.24
          ? 'prev'
          : x > width * 0.76
            ? 'next'
            : 'chrome';
    host.dispatchEvent(new CustomEvent('reading-gesture', { detail: action }));
  };
  surface.addEventListener('pointerdown', down);
  surface.addEventListener('pointerup', up);
  return () => {
    surface.removeEventListener('pointerdown', down);
    surface.removeEventListener('pointerup', up);
  };
}
