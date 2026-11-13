/** One owner for touch paging on the host and isolated EPUB documents. */
export function bindReadingGestures(
  surface: Document | HTMLElement,
  host: HTMLElement,
) {
  type Point = { x: number; y: number; time: number };
  let start: Point | undefined;
  let mouse: Point | undefined;
  let hold: ReturnType<typeof setTimeout> | undefined;
  const doc = (
    surface.nodeType === 9 ? surface : surface.ownerDocument
  ) as Document;
  const interactive = (target: EventTarget | null) =>
    (target as Element)?.closest?.('a,button,input,select,textarea');
  const point = (p: { clientX: number; clientY: number }): Point => ({
    x: p.clientX,
    y: p.clientY,
    time: Date.now(),
  });
  const finish = (first: Point, last: Point) => {
    if (doc.getSelection()?.toString()) return;
    const dx = last.x - first.x,
      dy = last.y - first.y;
    let action: string;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy))
      action = dx < 0 ? 'next' : 'prev';
    else {
      if (
        Math.abs(dx) > 12 ||
        Math.abs(dy) > 12 ||
        last.time - first.time > 500
      )
        return;
      const frameLeft =
        surface.nodeType === 9
          ? (doc.defaultView?.frameElement?.getBoundingClientRect().left ?? 0)
          : 0;
      const x = last.x + frameLeft - host.getBoundingClientRect().left;
      action =
        x < host.clientWidth * 0.24
          ? 'prev'
          : x > host.clientWidth * 0.76
            ? 'next'
            : 'chrome';
    }
    host.dispatchEvent(new CustomEvent('reading-gesture', { detail: action }));
  };
  const touchDown = (event: Event) => {
    const e = event as TouchEvent;
    start =
      e.touches.length === 1 && !interactive(e.target)
        ? point(e.touches[0])
        : undefined;
    clearTimeout(hold);
    if (start && !doc.getSelection()?.toString()) {
      const first = start;
      hold = setTimeout(() => {
        if (start !== first || doc.getSelection()?.toString()) return;
        // Native Android selection normally wins. This fallback also supports
        // Chromium surfaces that do not synthesize a native long-press menu.
        const range = (
          doc as Document & {
            caretRangeFromPoint?: (x: number, y: number) => Range | null;
          }
        ).caretRangeFromPoint?.(first.x, first.y);
        const node = range?.startContainer;
        if (
          !range ||
          node?.nodeType !== Node.TEXT_NODE ||
          (surface.nodeType !== 9 && !(surface as HTMLElement).contains(node))
        )
          return;
        const text = node.textContent ?? '';
        const offset = range.startOffset;
        const word = Array.from(
          new Intl.Segmenter('ru', { granularity: 'word' }).segment(text),
        ).find(
          (part) =>
            part.isWordLike &&
            offset >= part.index &&
            offset <= part.index + part.segment.length,
        );
        if (!word) return;
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word.segment.length);
        doc.getSelection()?.removeAllRanges();
        doc.getSelection()?.addRange(range);
      }, 600);
    }
    // Block Foliate's velocity/snap state, but keep native selection and pinch zoom.
    e.stopImmediatePropagation();
  };
  const touchMove = (event: Event) => {
    const e = event as TouchEvent;
    if (
      start &&
      (e.touches.length !== 1 ||
        Math.abs(e.touches[0].clientX - start.x) > 12 ||
        Math.abs(e.touches[0].clientY - start.y) > 12)
    )
      clearTimeout(hold);
    if (e.touches.length !== 1) start = undefined;
    if (
      start &&
      !doc.getSelection()?.toString() &&
      Math.abs(e.touches[0].clientX - start.x) > 12
    )
      e.preventDefault();
    e.stopImmediatePropagation();
  };
  const touchEnd = (event: Event) => {
    clearTimeout(hold);
    const e = event as TouchEvent;
    const first = start;
    start = undefined;
    e.stopImmediatePropagation();
    if (first && e.changedTouches[0]) {
      if (Date.now() - first.time < 500 && !doc.getSelection()?.toString())
        e.preventDefault();
      finish(first, point(e.changedTouches[0]));
    }
  };
  const cancel = () => {
    clearTimeout(hold);
    start = undefined;
    mouse = undefined;
  };
  const down = (event: Event) => {
    const e = event as PointerEvent;
    if (e.pointerType === 'touch' || e.button !== 0 || interactive(e.target))
      return;
    mouse = point(e);
  };
  const up = (event: Event) => {
    const e = event as PointerEvent;
    const first = mouse;
    mouse = undefined;
    if (e.pointerType !== 'touch' && first) finish(first, point(e));
  };
  const handlers = {
    touchstart: touchDown,
    touchmove: touchMove,
    touchend: touchEnd,
    touchcancel: cancel,
    pointerdown: down,
    pointerup: up,
  };
  for (const [name, handler] of Object.entries(handlers))
    surface.addEventListener(name, handler, { capture: true, passive: false });
  return () => {
    clearTimeout(hold);
    for (const [name, handler] of Object.entries(handlers))
      surface.removeEventListener(name, handler, true);
  };
}
