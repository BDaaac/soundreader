import type { Annotation } from '../core/model';
export type TextSelection = Pick<
  Annotation,
  'chapter' | 'start' | 'end' | 'text' | 'cfi'
> & { rect?: { left: number; top: number; bottom: number; right: number } };

export function rangeOffsets(root: HTMLElement, range: Range) {
  const prefix = root.ownerDocument.createRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  return { start, end: start + range.toString().length };
}
export function offsetRange(root: HTMLElement, start: number, end: number) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  let total = 0,
    found = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (!found && start <= total + length) {
      range.setStart(node, Math.max(0, start - total));
      found = true;
    }
    if (found && end <= total + length) {
      range.setEnd(node, Math.max(0, end - total));
      return range;
    }
    total += length;
  }
}

export function highlightQuotes(
  root: HTMLElement,
  quotes: Annotation[],
  chapter: number,
) {
  const win = root.ownerDocument.defaultView as unknown as {
    CSS: { highlights?: Map<string, unknown> };
    Highlight?: new (...ranges: Range[]) => unknown;
  };
  const ranges = quotes
    .filter((a) => a.kind === 'quote' && a.chapter === chapter)
    .map((a) => offsetRange(root, a.start, a.end))
    .filter((r): r is Range => !!r);
  if (win?.Highlight && win.CSS.highlights)
    win.CSS.highlights.set('saved-quotes', new win.Highlight(...ranges));
  for (const color of ['gold', 'green', 'blue', 'pink']) {
    const colored = quotes
      .filter(
        (a) =>
          a.kind === 'quote' &&
          a.chapter === chapter &&
          (a.color ?? 'gold') === color,
      )
      .map((a) => offsetRange(root, a.start, a.end))
      .filter((r): r is Range => !!r);
    if (win?.Highlight && win.CSS.highlights)
      win.CSS.highlights.set(`quote-${color}`, new win.Highlight(...colored));
  }
  root.dataset.quoteCount = String(ranges.length);
}

export function bindSelection(
  root: HTMLElement,
  host: HTMLElement,
  chapter: number,
  cfi?: (range: Range) => string,
) {
  const doc = root.ownerDocument;
  const update = () => {
    const selection = doc.getSelection();
    if (
      !selection?.rangeCount ||
      selection.isCollapsed ||
      !selection.toString().trim()
    )
      return;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;
    const rect =
      Array.from(range.getClientRects()).find(
        (r) =>
          r.width > 0 &&
          r.right > 0 &&
          r.left < (doc.defaultView?.innerWidth ?? innerWidth),
      ) ?? range.getBoundingClientRect();
    const frame = doc.defaultView?.frameElement?.getBoundingClientRect();
    host.dispatchEvent(
      new CustomEvent<TextSelection>('reading-selection', {
        detail: {
          chapter,
          ...rangeOffsets(root, range),
          text: selection.toString(),
          cfi: cfi?.(range),
          rect: {
            left: rect.left + (frame?.left ?? 0),
            right: rect.right + (frame?.left ?? 0),
            top: rect.top + (frame?.top ?? 0),
            bottom: rect.bottom + (frame?.top ?? 0),
          },
        },
      }),
    );
  };
  doc.addEventListener('selectionchange', update);
  return () => doc.removeEventListener('selectionchange', update);
}
export const quoteCSS =
  '::highlight(quote-gold){background:#efc34a99;color:inherit}::highlight(quote-green){background:#68b88e88;color:inherit}::highlight(quote-blue){background:#77aaff88;color:inherit}::highlight(quote-pink){background:#e68fba88;color:inherit}::highlight(read-aloud){background:#91b9ff88;color:inherit}';
export function speechHighlight(root: HTMLElement, text: string, from: number) {
  if (!text) {
    (
      root.ownerDocument.defaultView as unknown as {
        CSS?: { highlights?: Map<string, unknown> };
      } | null
    )?.CSS?.highlights?.delete('read-aloud');
    return { range: undefined, end: 0 };
  }
  const start = (root.textContent ?? '').indexOf(text, from);
  const range =
    start < 0 ? undefined : offsetRange(root, start, start + text.length);
  const win = root.ownerDocument.defaultView as unknown as {
    CSS: { highlights: Map<string, unknown> };
    Highlight: new (...ranges: Range[]) => unknown;
  };
  if (win?.Highlight)
    win.CSS.highlights.set(
      'read-aloud',
      new win.Highlight(...(range ? [range] : [])),
    );
  return { range, end: start < 0 ? from : start + text.length };
}
