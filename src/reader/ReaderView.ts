import { pageKey } from './keyboard';
import type { Annotation, Book, Chapter, Position } from '../core/model';
import {
  bindSelection,
  highlightQuotes,
  quoteCSS,
  rangeOffsets,
  speechHighlight,
} from './annotations';
import { normalize, textBlocks } from '../core/text';
import { mapParagraphIndex } from '../music/ost';
import { db, repository } from '../storage/repository';
export type Theme = 'light' | 'dark' | 'sepia' | 'black';
import type { ReadingPreferences } from '../ui/preferences';
import { readerFontCSS } from './fonts';
import { bindReadingGestures } from './gestures';
import {
  buildReaderStyles,
  extractFootnoteText,
  isFootnoteLink,
  prepareDocumentTypography,
} from './typography';
export interface ReaderView {
  open(
    host: HTMLElement,
    book: Book,
    chapters: Chapter[],
    position: Position | undefined,
    onPosition: (p: Position) => void,
  ): Promise<void>;
  next(): Promise<void>;
  prev(): Promise<void>;
  goTo(chapter: number): Promise<void>;
  goToFraction(fraction: number): Promise<void>;
  chapterFractions(): number[];
  jumpTo(annotation: Annotation): Promise<void>;
  setAnnotations(annotations: Annotation[]): void;
  clearSelection(): void;
  speakHighlight(
    text: string,
    chapter: number,
    reset?: boolean,
    paragraph?: number,
  ): void;
  style(fontSize: number, theme: Theme, prefs?: ReadingPreferences): void;
  destroy(): void;
}
interface FoliateBook {
  sections: { load: () => Promise<string> | string }[];
  metadata?: { language?: string | string[] };
  destroy?: () => void;
}
interface FoliateElement extends HTMLElement {
  open(book: FoliateBook): Promise<void>;
  init(options: {
    lastLocation?: string;
    showTextStart?: boolean;
  }): Promise<void>;
  next(): Promise<void>;
  prev(): Promise<void>;
  goTo(target: number | string): Promise<void>;
  goToFraction(fraction: number): Promise<void>;
  getCFI(index: number, range: Range): string;
  resolveCFI(cfi: string): { index: number; anchor: (doc: Document) => Range };
  getSectionFractions(): number[];
  close(): void;
  renderer: HTMLElement & {
    setStyles?(css: string | [string, string]): void;
    render?(): void;
    page: number;
    pages: number;
  };
}
const colors: Record<Theme, [string, string]> = {
  light: ['#f8f9fc', '#202839'],
  dark: ['#192131', '#e5e9f2'],
  sepia: ['#f3e8d3', '#403527'],
  black: ['#000000', '#eeeeee'],
};
export class FoliateReader implements ReaderView {
  clearSelection() {
    for (const doc of this.documents.keys())
      doc.getSelection()?.removeAllRanges();
  }
  private speechOffset = 0;
  speakHighlight(text: string, chapter: number, reset = false, paragraph = 0) {
    if (reset) this.speechOffset = 0;
    const doc = [...this.documents].find(([, index]) => index === chapter)?.[0];
    if (!doc) return;
    if (reset && text) {
      const block = textBlocks(doc.body)[paragraph];
      if (block) {
        const range = doc.createRange();
        range.selectNodeContents(block);
        this.speechOffset = rangeOffsets(doc.body, range).start;
      }
    }
    const result = speechHighlight(doc.body, text, this.speechOffset);
    this.speechOffset = result.end;
    if (text && result.range)
      void this.view?.goTo(this.view.getCFI(chapter, result.range));
  }
  private annotations: Annotation[] = [];
  private documents = new Map<Document, number>();
  private unbind = new Map<Document, (() => void)[]>();
  setAnnotations(annotations: Annotation[]) {
    this.annotations = annotations;
    for (const [doc, index] of this.documents) {
      highlightQuotes(doc.body, annotations, index);
      for (const a of annotations.filter(
        (a) =>
          a.kind === 'bookmark' &&
          a.chapter === index &&
          a.cfi &&
          a.position &&
          a.position.visibleStart === undefined,
      )) {
        try {
          const range = this.view?.resolveCFI(a.cfi!).anchor(doc);
          if (range) {
            const offsets = rangeOffsets(doc.body, range);
            void db.annotations.update(a.id, {
              position: {
                ...a.position!,
                visibleStart: offsets.start,
                visibleEnd: offsets.end,
              },
              text: range.toString().trim().slice(0, 120) || a.text,
            });
          }
        } catch {
          /* Keep an older bookmark usable when its CFI cannot be resolved. */
        }
      }
    }
  }
  jumpTo(annotation: Annotation) {
    return this.navigate(() =>
      this.view?.goTo(annotation.cfi ?? annotation.chapter),
    );
  }
  private lastStyle = '';
  private currentPrefs?: ReadingPreferences;
  private currentFontSize = 20;
  private currentTheme: Theme = 'sepia';
  private motion = matchMedia('(prefers-reduced-motion: reduce)');
  private updateMotion = () =>
    this.view?.renderer.toggleAttribute('animated', !this.motion.matches);
  constructor() {
    this.motion.addEventListener('change', this.updateMotion);
  }
  private jumping = false;
  private view?: FoliateElement;
  private urls: string[] = [];
  private disposed = false;
  private navigation: Promise<void> = Promise.resolve();
  async open(
    host: HTMLElement,
    book: Book,
    chapters: Chapter[],
    position: Position | undefined,
    onPosition: (p: Position) => void,
  ) {
    await customElements.whenDefined('foliate-view');
    const makeBook = (
      globalThis as unknown as {
        soundreaderMakeBook(file: File): Promise<FoliateBook>;
      }
    ).soundreaderMakeBook;
    const parsed = await makeBook(await repository.readBytes(book));
    if (this.disposed) {
      parsed.destroy?.();
      return;
    }
    const rawLang = parsed.metadata?.language;
    const bookLang = Array.isArray(rawLang) ? rawLang[0] : rawLang;
    // Upstream enables iframe scripts for WebKit. Sanitize before navigation and enforce a document CSP.
    for (const section of parsed.sections) {
      const load = section.load.bind(section);
      let safeUrl: string | undefined;
      section.load = async () => {
        if (safeUrl) return safeUrl;
        const original = await load();
        const response = await fetch(original);
        const text = await response.text();
        const xhtml =
          response.headers.get('content-type')?.includes('xhtml') ||
          /xmlns=["']http:\/\/www.w3.org\/1999\/xhtml/.test(text);
        const mime = xhtml ? 'application/xhtml+xml' : 'text/html';
        const doc = new DOMParser().parseFromString(text, mime);
        doc
          .querySelectorAll(
            'script,iframe,object,embed,form,base,meta[http-equiv]',
          )
          .forEach((e) => e.remove());
        for (const el of doc.querySelectorAll('*'))
          for (const attr of Array.from(el.attributes))
            if (
              /^on/i.test(attr.name) ||
              /^\s*(javascript|vbscript):/i.test(attr.value)
            )
              el.removeAttribute(attr.name);
        prepareDocumentTypography(doc, bookLang);
        const meta = doc.createElementNS(
          'http://www.w3.org/1999/xhtml',
          'meta',
        );
        meta.setAttribute('http-equiv', 'Content-Security-Policy');
        meta.setAttribute(
          'content',
          "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src 'self' blob: data:; script-src 'none'; connect-src 'none'; form-action 'none'",
        );
        doc.head.prepend(meta);
        safeUrl = URL.createObjectURL(
          new Blob(
            [
              '<!DOCTYPE html>' +
                (xhtml
                  ? new XMLSerializer().serializeToString(doc.documentElement)
                  : doc.documentElement.outerHTML),
            ],
            { type: mime },
          ),
        );
        this.urls.push(safeUrl);
        return safeUrl;
      };
    }
    const view = document.createElement('foliate-view') as FoliateElement;
    this.view = view;
    host.replaceChildren(view);
    view.addEventListener('external-link', (e) => e.preventDefault());
    view.addEventListener('link', (e) => {
      const detail = (e as CustomEvent<{ a?: Element; href?: string }>).detail;
      const a = detail?.a;
      const href = detail?.href ?? a?.getAttribute('href') ?? '';
      if (!a || !href || !isFootnoteLink(a)) return;
      const ownerDoc = a.ownerDocument;
      let note = ownerDoc
        ? extractFootnoteText(ownerDoc, href, a.textContent ?? '')
        : null;
      if (!note) {
        for (const doc of this.documents.keys()) {
          note = extractFootnoteText(doc, href, a.textContent ?? '');
          if (note) break;
        }
      }
      if (note) {
        e.preventDefault();
        host.dispatchEvent(
          new CustomEvent('reading-footnote', {
            detail: { title: note.title, text: note.text, href },
          }),
        );
      }
    });
    view.addEventListener('load', (event) => {
      const { doc, index } = (
        event as CustomEvent<{ doc: Document; index: number }>
      ).detail;
      prepareDocumentTypography(doc, bookLang);
      for (const previous of this.documents.keys()) {
        if (!previous.defaultView?.frameElement?.isConnected) {
          this.unbind.get(previous)?.forEach((fn) => fn());
          this.unbind.delete(previous);
          this.documents.delete(previous);
        }
      }
      this.documents.set(doc, index);
      this.unbind.set(doc, [
        bindReadingGestures(doc, host),
        bindSelection(doc.body, host, index, (range) =>
          view.getCFI(index, range),
        ),
      ]);
      highlightQuotes(doc.body, this.annotations, index);
      doc.addEventListener('keydown', (key) => {
        const direction = pageKey(key, this.currentPrefs);
        if (direction) {
          key.preventDefault();
          void this[direction]().catch(() => {});
        }
      });
    });
    let previousParagraph = position?.paragraph ?? 0;
    let previousChapter = position?.chapter ?? 0;
    view.addEventListener('relocate', (e) => {
      const detail = (
        e as CustomEvent<{
          cfi: string;
          section: { current: number };
          location?: { current: number; total: number };
          fraction?: number;
          range: Range;
        }>
      ).detail;
      const chapter = detail.section.current;
      const ps = chapters[chapter]?.paragraphs ?? [];
      const range = detail.range;
      const doc = range?.startContainer.ownerDocument;
      const blocks = doc ? textBlocks(doc.body) : [];
      let paragraph: number;
      let block: number;
      let offset = 0;
      const containing = blocks.findIndex(
        (el) => range && el.contains(range.startContainer),
      );
      if (containing >= 0) {
        block = containing;
        const prefix = doc!.createRange();
        prefix.selectNodeContents(blocks[containing]);
        prefix.setEnd(range.startContainer, range.startOffset);
        offset = normalize(prefix.toString()).length;
        const text = normalize(blocks[containing].textContent ?? '');
        const matches = ps
          .map((p, i) => (p === text ? i : -1))
          .filter((i) => i >= 0);
        paragraph =
          ps[containing] === text
            ? containing
            : matches.length === 1
              ? matches[0]
              : chapter === previousChapter
                ? previousParagraph
                : 0;
      } else {
        const visible = blocks.findIndex((el) => range?.intersectsNode(el));
        paragraph = block = Math.max(0, visible);
      }
      previousParagraph = paragraph;
      previousChapter = chapter;
      onPosition({
        bookId: book.id,
        chapter,
        paragraph,
        mapParagraph: mapParagraphIndex(blocks, block),
        offset,
        visibleStart:
          range && doc ? rangeOffsets(doc.body, range).start : undefined,
        visibleEnd:
          range && doc ? rangeOffsets(doc.body, range).end : undefined,
        snippet: range?.toString().trim().slice(0, 120),
        bookPage: detail.location?.current,
        bookPages: detail.location?.total,
        navigation: this.jumping,
        cfi: detail.cfi,
        page: Number.isFinite(view.renderer.page)
          ? Math.max(0, view.renderer.page - 1)
          : 0,
        pages: Number.isFinite(view.renderer.pages)
          ? Math.max(1, view.renderer.pages - 2)
          : 1,
        fraction: detail.fraction,
        updatedAt: Date.now(),
        wpm: position?.wpm ?? 250,
      });
    });
    await view.open(parsed);
    view.renderer.setAttribute('max-column-count', '1');
    view.renderer.setAttribute('max-inline-size', '720px');
    view.renderer.setAttribute('margin', '24px');
    this.applyStyle(this.currentFontSize, this.currentTheme, this.currentPrefs);
    await view.init(
      position?.cfi ? { lastLocation: position.cfi } : { showTextStart: true },
    );
  }
  private navigate(action: () => Promise<void> | undefined) {
    this.navigation = this.navigation.then(async () => {
      if (!this.disposed) await action();
    });
    return this.navigation;
  }
  next() {
    return this.navigate(() => this.view?.next());
  }
  prev() {
    return this.navigate(() => this.view?.prev());
  }
  goTo(chapter: number) {
    return this.navigate(async () => {
      this.jumping = true;
      try {
        await this.view?.goTo(chapter);
      } finally {
        this.jumping = false;
      }
    });
  }
  goToFraction(fraction: number) {
    return this.navigate(() => this.view?.goToFraction(fraction));
  }
  chapterFractions() {
    return this.view?.getSectionFractions() ?? [];
  }
  style(fontSize: number, theme: Theme, prefs?: ReadingPreferences) {
    this.currentFontSize = fontSize;
    this.currentTheme = theme;
    this.currentPrefs = prefs ? { ...prefs, font: fontSize, theme } : undefined;
    const signature = JSON.stringify([fontSize, theme, prefs]);
    if (signature === this.lastStyle) return;
    this.lastStyle = signature;
    this.applyStyle(fontSize, theme, prefs);
  }
  private applyStyle(
    fontSize: number,
    theme: Theme,
    prefs?: ReadingPreferences,
  ) {
    if (!this.view) return;
    const [bg, fg] = colors[theme];
    this.view.style.background = bg;
    this.view.style.color = fg;
    const spread = Boolean(prefs?.spread);
    this.view.renderer.setAttribute('max-column-count', spread ? '2' : '1');
    this.view.renderer.setAttribute(
      'max-inline-size',
      spread ? '400px' : '720px',
    );
    const rawMargin = prefs?.margin ?? 16;
    const verticalMargin = Math.max(10, rawMargin);
    const horizontalMargin = spread
      ? Math.max(18, rawMargin)
      : Math.max(8, rawMargin);
    this.view.renderer.setAttribute('margin', `${verticalMargin}px`);
    this.view.renderer.setAttribute(
      'flow',
      prefs?.mode === 'scroll' ? 'scrolled' : 'paginated',
    );
    const width = this.view.clientWidth || 412;
    const gutter = horizontalMargin * 2;
    this.view.renderer.setAttribute(
      'gap',
      `${(gutter / (width + gutter)) * 100}%`,
    );
    this.view.renderer.toggleAttribute(
      'animated',
      !matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    const [beforeCSS, afterCSS] = buildReaderStyles(fontSize, theme, prefs);
    this.view.renderer.setStyles?.([
      `${readerFontCSS}${beforeCSS}`,
      `${quoteCSS}${afterCSS}`,
    ]);
    this.view.renderer.render?.();
  }
  destroy() {
    this.disposed = true;
    this.unbind.forEach((callbacks) => callbacks.forEach((fn) => fn()));
    this.unbind.clear();
    this.documents.clear();
    this.motion.removeEventListener('change', this.updateMotion);
    this.view?.close();
    this.view?.remove();
    this.urls.forEach(URL.revokeObjectURL);
  }
}
export { TextReader } from './TextReader';
