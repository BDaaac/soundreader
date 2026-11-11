import { readingDefaults } from '../ui/preferences';
import type { Book, Chapter, Position } from '../core/model';
import type { ReaderView, Theme } from './ReaderView';
const colors: Record<Theme, [string, string]> = {
  light: ['#f8f9fc', '#202839'],
  dark: ['#192131', '#e5e9f2'],
  sepia: ['#f3e8d3', '#403527'],
  black: ['#000000', '#eeeeee'],
};
/** A small CSS-column paginator. Text is inserted as textContent, never HTML. */
export class TextReader implements ReaderView {
  private jumping = false;
  private prefs = readingDefaults;
  private host?: HTMLElement;
  private flow?: HTMLElement;
  private viewport?: HTMLElement;
  private book?: Book;
  private chapters: Chapter[] = [];
  private chapter = 0;
  private paragraph = 0;
  private offset = 0;
  private page = 0;
  private pages = 1;
  private stride = 0;
  private font = 20;
  private theme: Theme = 'light';
  private callback?: (p: Position) => void;
  private observer?: ResizeObserver;
  private frame = 0;
  private wpm = 250;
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
    this.offset = position?.offset ?? 0;
    this.wpm = position?.wpm ?? 250;
    this.callback = onPosition;
    this.layout();
    let width = host.clientWidth,
      height = host.clientHeight;
    this.observer = new ResizeObserver(() => {
      if (host.clientWidth === width && host.clientHeight === height) return;
      width = host.clientWidth;
      height = host.clientHeight;
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => this.layout());
    });
    this.observer.observe(host);
  }
  private layout(lastPage = false) {
    if (!this.host) return;
    const viewport = document.createElement('div');
    viewport.className = 'txt-viewport';
    const flow = document.createElement('article');
    flow.className = 'txt-flow';
    const [bg, fg] = colors[this.theme];
    viewport.style.background = bg;
    viewport.style.color = fg;
    flow.style.fontSize = `${this.font}px`;
    flow.style.fontFamily = `"${this.prefs.family}", serif`;
    flow.style.lineHeight = String(this.prefs.lineHeight);
    flow.style.textAlign = this.prefs.align;
    viewport.style.padding = `${this.prefs.margin}px`;
    const width = Math.max(120, this.host.clientWidth - this.prefs.margin * 2),
      height = Math.max(120, this.host.clientHeight - this.prefs.margin * 2);
    this.stride = width + 40;
    Object.assign(flow.style, {
      width: `${width}px`,
      height: `${height}px`,
      columnWidth: `${width}px`,
      columnGap: '40px',
      columnFill: 'auto',
    });
    for (const text of this.chapters[this.chapter].paragraphs) {
      const p = document.createElement('p');
      p.textContent = text;
      flow.append(p);
    }
    viewport.append(flow);
    this.host.replaceChildren(viewport);
    this.flow = flow;
    this.viewport = viewport;
    this.pages = Math.max(1, Math.ceil((flow.scrollWidth + 40) / this.stride));
    let target = 0;
    const node = flow.children[this.paragraph]?.firstChild;
    if (node) {
      const range = document.createRange();
      range.setStart(
        node,
        Math.min(this.offset, node.textContent?.length ?? 0),
      );
      range.setEnd(
        node,
        Math.min(this.offset + 1, node.textContent?.length ?? 0),
      );
      target = Math.floor(
        Math.max(
          0,
          range.getBoundingClientRect().left -
            flow.getBoundingClientRect().left,
        ) / this.stride,
      );
    }
    this.show(lastPage ? this.pages - 1 : target, !lastPage);
  }
  private show(page: number, preserveAnchor = false) {
    if (!this.flow || !this.viewport || !this.book) return;
    this.page = Math.max(0, Math.min(page, this.pages - 1));
    this.flow.style.transform = `translateX(${-this.page * this.stride}px)`;
    const left = this.viewport.getBoundingClientRect().left + this.prefs.margin;
    let paragraph = 0,
      offset = 0;
    for (const [i, p] of Array.from(this.flow.children).entries()) {
      const node = p.firstChild;
      if (!node) continue;
      const range = document.createRange();
      range.selectNodeContents(p);
      if (
        !Array.from(range.getClientRects()).some(
          (r) => r.right > left && r.left < left + this.stride - 40,
        )
      )
        continue;
      paragraph = i;
      let low = 0,
        high = node.textContent?.length ?? 0;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        range.setStart(node, mid);
        range.setEnd(node, Math.min(mid + 1, node.textContent?.length ?? 0));
        if (range.getBoundingClientRect().right > left) high = mid;
        else low = mid + 1;
      }
      offset = low;
      break;
    }
    if (preserveAnchor) {
      paragraph = this.paragraph;
      offset = this.offset;
    }
    this.paragraph = paragraph;
    this.offset = offset;
    this.callback?.({
      bookId: this.book.id,
      chapter: this.chapter,
      paragraph,
      navigation: this.jumping,
      offset,
      page: this.page,
      pages: this.pages,
      fraction: (this.chapter + this.page / this.pages) / this.chapters.length,
      updatedAt: Date.now(),
      wpm: this.wpm,
    });
  }
  async next() {
    if (this.page + 1 < this.pages) this.show(this.page + 1);
    else if (this.chapter + 1 < this.chapters.length) {
      this.chapter++;
      this.paragraph = 0;
      this.offset = 0;
      this.layout();
    }
  }
  async prev() {
    if (this.page > 0) this.show(this.page - 1);
    else if (this.chapter > 0) {
      this.chapter--;
      this.paragraph = 0;
      this.offset = 0;
      this.layout(true);
    }
  }
  async goTo(chapter: number) {
    this.jumping = true;
    this.chapter = chapter;
    this.paragraph = 0;
    this.offset = 0;
    this.layout();
    this.jumping = false;
  }
  style(fontSize: number, theme: Theme, prefs = readingDefaults) {
    if (
      this.font === fontSize &&
      this.theme === theme &&
      JSON.stringify(this.prefs) === JSON.stringify(prefs)
    )
      return;
    this.prefs = prefs;
    this.font = fontSize;
    this.theme = theme;
    this.layout();
  }
  destroy() {
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
    this.host?.replaceChildren();
  }
}
