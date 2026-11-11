import { pageKey } from './keyboard';
import type { Book, Chapter, Position } from '../core/model';
import { normalize, textBlocks } from '../core/text';
import { repository } from '../storage/repository';
export type Theme = 'light' | 'dark' | 'sepia' | 'black';
import type { ReadingPreferences } from '../ui/preferences';
import { readerFontCSS } from './fonts';
import { bindReadingGestures } from './gestures';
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
  style(fontSize: number, theme: Theme, prefs?: ReadingPreferences): void;
  destroy(): void;
}
interface FoliateBook {
  sections: { load: () => Promise<string> | string }[];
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
  goTo(target: number): Promise<void>;
  close(): void;
  renderer: HTMLElement & {
    setStyles(css: string): void;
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
  private lastStyle = '';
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
    view.addEventListener('load', (event) => {
      const { doc } = (event as CustomEvent<{ doc: Document }>).detail;
      bindReadingGestures(doc, host);
      doc.addEventListener('keydown', (key) => {
        const direction = pageKey(key);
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
      const doc = range.startContainer.ownerDocument;
      const blocks = doc ? textBlocks(doc.body) : [];
      let paragraph: number;
      let offset = 0;
      const containing = blocks.findIndex((el) =>
        el.contains(range.startContainer),
      );
      if (containing >= 0) {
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
        const visible = blocks.findIndex((el) => range.intersectsNode(el));
        paragraph = Math.max(0, visible);
      }
      previousParagraph = paragraph;
      previousChapter = chapter;
      onPosition({
        bookId: book.id,
        chapter,
        paragraph,
        offset,
        navigation: this.jumping,
        cfi: detail.cfi,
        page: Math.max(0, view.renderer.page - 1),
        pages: Math.max(1, view.renderer.pages - 2),
        fraction: detail.fraction,
        updatedAt: Date.now(),
        wpm: position?.wpm ?? 250,
      });
    });
    await view.open(parsed);
    view.renderer.setAttribute('max-column-count', '1');
    view.renderer.setAttribute('max-inline-size', '720px');
    view.renderer.setAttribute('margin', '24px');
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
  style(fontSize: number, theme: Theme, prefs?: ReadingPreferences) {
    const signature = JSON.stringify([fontSize, theme, prefs]);
    if (signature === this.lastStyle) return;
    this.lastStyle = signature;
    const [bg, fg] = colors[theme];
    this.view?.renderer.setAttribute('margin', `${prefs?.margin ?? 24}px`);
    const width = this.view?.clientWidth ?? 412;
    const gutter = (prefs?.margin ?? 24) * 2;
    this.view?.renderer.setAttribute(
      'gap',
      `${(gutter / (width + gutter)) * 100}%`,
    );
    this.view?.renderer.toggleAttribute(
      'animated',
      !matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    this.view?.renderer.setStyles(
      `${readerFontCSS}html,body{background:${bg}!important;color:${fg}!important}body{font-family:"${prefs?.family ?? 'PT Serif'}",serif!important;font-size:${fontSize}px!important;line-height:${prefs?.lineHeight ?? 1.7}!important}p{text-align:${prefs?.align ?? 'left'}!important}a{color:inherit!important}`,
    );
  }
  destroy() {
    this.disposed = true;
    this.motion.removeEventListener('change', this.updateMotion);
    this.view?.close();
    this.view?.remove();
    this.urls.forEach(URL.revokeObjectURL);
  }
}
export { TextReader } from './TextReader';
