import type { Annotation } from '../core/model';
export type TextSelection = Pick<
  Annotation,
  'chapter' | 'start' | 'end' | 'text' | 'cfi'
>;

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
    host.dispatchEvent(
      new CustomEvent<TextSelection>('reading-selection', {
        detail: {
          chapter,
          ...rangeOffsets(root, range),
          text: selection.toString(),
          cfi: cfi?.(range),
        },
      }),
    );
  };
  doc.addEventListener('selectionchange', update);
  return () => doc.removeEventListener('selectionchange', update);
}
export const quoteCSS =
  '::highlight(saved-quotes){background:#d9b84c66;color:inherit}::highlight(read-aloud){background:#91b9ff88;color:inherit}';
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
