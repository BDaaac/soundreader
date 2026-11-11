import type { Book, Chapter, Position } from '../core/model';
import { normalize, textBlocks } from '../core/text';
import { repository } from '../storage/repository';
export type Theme = 'light' | 'dark' | 'sepia';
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
  style(fontSize: number, theme: Theme): void;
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
  renderer: HTMLElement & { setStyles(css: string): void };
}
const colors: Record<Theme, [string, string]> = {
  light: ['#ffffff', '#26364a'],
  dark: ['#202b3a', '#e0e6ef'],
  sepia: ['#f2e8d4', '#44382b'],
};
export class FoliateReader implements ReaderView {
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
        const text = await (await fetch(original)).text();
        const doc = new DOMParser().parseFromString(text, 'text/html');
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
        const meta = doc.createElement('meta');
        meta.httpEquiv = 'Content-Security-Policy';
        meta.content =
          "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:; script-src 'none'; connect-src 'none'; form-action 'none'";
        doc.head.prepend(meta);
        safeUrl = URL.createObjectURL(
          new Blob([doc.documentElement.outerHTML], { type: 'text/html' }),
        );
        this.urls.push(safeUrl);
        return safeUrl;
      };
    }
    const view = document.createElement('foliate-view') as FoliateElement;
    this.view = view;
    host.replaceChildren(view);
    view.addEventListener('external-link', (e) => e.preventDefault());
    view.addEventListener('relocate', (e) => {
      const detail = (
        e as CustomEvent<{
          cfi: string;
          section: { current: number };
          range: Range;
        }>
      ).detail;
      const chapter = detail.section.current;
      const ps = chapters[chapter]?.paragraphs ?? [];
      const range = detail.range;
      const doc = range.startContainer.ownerDocument;
      const blocks = doc ? textBlocks(doc.body) : [];
      let paragraph: number;
      const containing = blocks.findIndex((el) =>
        el.contains(range.startContainer),
      );
      if (containing >= 0) {
        const text = normalize(blocks[containing].textContent ?? '');
        paragraph =
          ps[containing] === text ? containing : Math.max(0, ps.indexOf(text));
      } else {
        const visible = blocks.findIndex((el) => range.intersectsNode(el));
        paragraph = Math.max(0, visible);
      }
      onPosition({
        bookId: book.id,
        chapter,
        paragraph,
        cfi: detail.cfi,
        updatedAt: Date.now(),
        wpm: position?.wpm ?? 250,
      });
    });
    await view.open(parsed);
    view.renderer.setAttribute('max-column-count', '1');
    view.renderer.setAttribute('max-inline-size', '720px');
    view.renderer.setAttribute('margin', '36px');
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
    return this.navigate(() => this.view?.goTo(chapter));
  }
  style(fontSize: number, theme: Theme) {
    const [bg, fg] = colors[theme];
    this.view?.renderer.setStyles(
      `html,body{background:${bg}!important;color:${fg}!important}body{font-family:Georgia,serif!important;font-size:${fontSize}px!important;line-height:1.7!important}p{text-align:left!important}a{color:inherit!important}`,
    );
  }
  destroy() {
    this.disposed = true;
    this.view?.close();
    this.view?.remove();
    this.urls.forEach(URL.revokeObjectURL);
  }
}
export class TextReader implements ReaderView {
  private host?: HTMLElement;
  private book?: Book;
  private chapters: Chapter[] = [];
  private chapter = 0;
  private paragraph = 0;
  private callback?: (p: Position) => void;
  private font = 20;
  private theme: Theme = 'light';
  async open(
    host: HTMLElement,
    book: Book,
    chapters: Chapter[],
    position: Position | undefined,
    onPosition: (p: Position) => void,
  ) {
    this.host = host;
    this.book = book;
    this.chapters = chapters;
    this.chapter = position?.chapter ?? 0;
    this.paragraph = position?.paragraph ?? 0;
    this.callback = onPosition;
    this.render();
  }
  private render() {
    if (!this.host || !this.book) return;
    const article = document.createElement('article');
    article.className = 'txt-page';
    article.style.fontSize = `${this.font}px`;
    const [bg, fg] = colors[this.theme];
    article.style.background = bg;
    article.style.color = fg;
    for (const text of this.chapters[this.chapter].paragraphs.slice(
      this.paragraph,
      this.paragraph + 4,
    )) {
      const p = document.createElement('p');
      p.textContent = text;
      article.append(p);
    }
    this.host.replaceChildren(article);
    this.callback?.({
      bookId: this.book.id,
      chapter: this.chapter,
      paragraph: this.paragraph,
      updatedAt: Date.now(),
      wpm: 250,
    });
  }
  async next() {
    if (this.paragraph + 4 < this.chapters[this.chapter].paragraphs.length)
      this.paragraph += 4;
    else if (this.chapter + 1 < this.chapters.length) {
      this.chapter++;
      this.paragraph = 0;
    }
    this.render();
  }
  async prev() {
    if (this.paragraph > 0) this.paragraph = Math.max(0, this.paragraph - 4);
    else if (this.chapter > 0) {
      this.chapter--;
      this.paragraph =
        Math.floor(
          Math.max(0, this.chapters[this.chapter].paragraphs.length - 1) / 4,
        ) * 4;
    }
    this.render();
  }
  async goTo(chapter: number) {
    this.chapter = chapter;
    this.paragraph = 0;
    this.render();
  }
  style(fontSize: number, theme: Theme) {
    this.font = fontSize;
    this.theme = theme;
    this.render();
  }
  destroy() {
    this.host?.replaceChildren();
  }
}
