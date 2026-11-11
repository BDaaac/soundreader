/** Forward gestures from EPUB's isolated document without blocking selection or links. */
export function bindReadingGestures(
  surface: Document | HTMLElement,
  host: HTMLElement,
) {
  let start: { x: number; y: number; time: number } | undefined;
  let touchStart: { x: number; y: number } | undefined;
  const touchDown = (event: Event) => {
    const touch = (event as TouchEvent).changedTouches[0];
    if (touch) touchStart = { x: touch.clientX, y: touch.clientY };
  };
  const touchEnd = (event: Event) => {
    const touch = (event as TouchEvent).changedTouches[0];
    // Foliate snaps on every touchend. For taps that races our page turn,
    // especially with animation enabled; leave only real swipes to its pager.
    if (
      surface.nodeType === 9 &&
      touchStart &&
      touch &&
      Math.abs(touch.clientX - touchStart.x) < 12 &&
      Math.abs(touch.clientY - touchStart.y) < 12
    )
      event.stopImmediatePropagation();
    touchStart = undefined;
  };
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
    if (isDoc && touchStart && e.pointerType === 'touch' && Math.abs(dx) > 48)
      return;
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
  surface.addEventListener('touchstart', touchDown, {
    capture: true,
    passive: true,
  });
  surface.addEventListener('touchend', touchEnd, {
    capture: true,
    passive: true,
  });
  return () => {
    surface.removeEventListener('pointerdown', down);
    surface.removeEventListener('pointerup', up);
    surface.removeEventListener('touchstart', touchDown, true);
    surface.removeEventListener('touchend', touchEnd, true);
  };
}
