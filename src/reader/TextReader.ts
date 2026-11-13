import { readingDefaults } from '../ui/preferences';
import type { Annotation, Book, Chapter, Position } from '../core/model';
import {
  bindSelection,
  highlightQuotes,
  speechHighlight,
  offsetRange,
} from './annotations';
import type { ReaderView, Theme } from './ReaderView';
import { fontStack, isSceneBreakText } from './typography';
const colors: Record<Theme, [string, string]> = {
  light: ['#f8f9fc', '#202839'],
  dark: ['#192131', '#e5e9f2'],
  sepia: ['#f3e8d3', '#403527'],
  black: ['#000000', '#eeeeee'],
};
/** A small CSS-column paginator. Text is inserted as textContent, never HTML. */
export class TextReader implements ReaderView {
  clearSelection() {
    document.getSelection()?.removeAllRanges();
  }
  private speechOffset = 0;
  speakHighlight(text: string, _chapter: number, reset = false, paragraph = 0) {
    if (!this.flow) return;
    if (reset)
      this.speechOffset = this.chapters[this.chapter].paragraphs
        .slice(0, paragraph)
        .reduce((sum, p) => sum + p.length, 0);
    const result = speechHighlight(this.flow, text, this.speechOffset);
    this.speechOffset = result.end;
    if (text && result.range) {
      const rect = result.range.getBoundingClientRect();
      const base = this.flow.getBoundingClientRect();
      this.show(
        Math.floor(
          Math.max(
            0,
            this.prefs.mode === 'scroll'
              ? rect.top - base.top
              : rect.left - base.left,
          ) / this.stride,
        ),
      );
    }
  }
  private annotations: Annotation[] = [];
  private unbindSelection?: () => void;
  setAnnotations(annotations: Annotation[]) {
    this.annotations = annotations;
    if (this.flow) highlightQuotes(this.flow, annotations, this.chapter);
  }
  async jumpTo(annotation: Annotation) {
    this.chapter = annotation.chapter;
    if (annotation.position) {
      this.paragraph = annotation.position.paragraph;
      this.offset = annotation.position.offset ?? 0;
    } else {
      let offset = annotation.start;
      this.paragraph = 0;
      for (const [i, text] of this.chapters[
        this.chapter
      ].paragraphs.entries()) {
        this.paragraph = i;
        if (offset <= text.length) break;
        offset -= text.length;
      }
      this.offset = offset;
    }
    this.layout();
  }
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
  private colGap = 40;
  private padX = 16;
  private padY = 16;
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
    flow.lang = 'ru';
    flow.style.fontWeight = String(this.prefs.weight);
    flow.style.hyphens =
      this.prefs.hyphenate && this.prefs.align === 'justify' ? 'auto' : 'none';
    const [bg, fg] = colors[this.theme];
    viewport.style.background = bg;
    viewport.style.color = fg;
    flow.style.fontSize = `${this.font}px`;
    flow.style.fontFamily = fontStack(this.prefs.family);
    flow.style.lineHeight = String(this.prefs.lineHeight);
    flow.style.textAlign = this.prefs.align;
    flow.style.textRendering = 'optimizeLegibility';
    flow.style.fontKerning = 'normal';
    flow.style.fontVariantLigatures = 'common-ligatures contextual';
    if (this.prefs.letterSpacing) {
      flow.style.letterSpacing = `${this.prefs.letterSpacing.toFixed(3)}em`;
    }
    this.padX = Math.max(8, this.prefs.margin);
    this.padY = Math.max(10, this.prefs.margin);
    this.colGap = Math.max(40, this.padX * 2);
    viewport.style.padding = `${this.padY}px ${this.padX}px`;
    const width = Math.max(120, this.host.clientWidth - this.padX * 2),
      height = Math.max(120, this.host.clientHeight - this.padY * 2);
    const columns = this.prefs.spread && width >= 520 ? 2 : 1;
    const colWidth =
      columns === 2 ? Math.floor((width - this.colGap) / 2) : width;
    this.stride = width + this.colGap;
    Object.assign(flow.style, {
      width: `${width}px`,
      height: `${height}px`,
      columnWidth: `${colWidth}px`,
      columnGap: `${this.colGap}px`,
      columnFill: 'auto',
    });
    if (this.prefs.mode === 'scroll') {
      Object.assign(flow.style, { height: 'auto', columnWidth: 'auto' });
      viewport.style.overflowY = 'auto';
      viewport.style.height = '100%';
    }
    const currentChapter = this.chapters[this.chapter];
    for (const [idx, text] of currentChapter.paragraphs.entries()) {
      const p = document.createElement('p');
      p.style.marginBlock = '0';
      p.style.widows = '2';
      p.style.orphans = '2';
      if (idx === 0 && text === currentChapter.title) {
        p.className = 'chapter-heading';
        p.style.textIndent = '0';
        p.style.textAlign = 'center';
        p.style.fontWeight = '700';
        p.style.fontSize = '1.26em';
        p.style.lineHeight = '1.25';
        p.style.margin = '0.85em 0 0.45em';
        p.style.hyphens = 'none';
      } else if (isSceneBreakText(text)) {
        p.className = 'scene-break';
        p.style.textIndent = '0';
        p.style.textAlign = 'center';
        p.style.margin = '0.85em 0';
        p.style.letterSpacing = '0.25em';
        p.style.hyphens = 'none';
      } else {
        const prevClass = flow.lastElementChild?.className ?? '';
        const unindented =
          prevClass === 'chapter-heading' || prevClass === 'scene-break';
        p.style.textIndent = unindented ? '0' : '1.25em';
      }
      p.textContent = text;
      flow.append(p);
    }
    viewport.append(flow);
    this.host.replaceChildren(viewport);
    this.flow = flow;
    this.viewport = viewport;
    this.unbindSelection?.();
    this.unbindSelection = bindSelection(flow, this.host, this.chapter);
    highlightQuotes(flow, this.annotations, this.chapter);
    if (this.prefs.mode === 'scroll') {
      this.stride = height;
      this.pages = Math.max(1, Math.ceil(flow.scrollHeight / height));
      const target =
        (flow.children[this.paragraph] as HTMLElement | undefined)?.offsetTop ??
        0;
      this.show(lastPage ? this.pages - 1 : Math.floor(target / height), true);
      viewport.addEventListener('scroll', () => {
        this.show(Math.floor(viewport.scrollTop / height), false, true);
      });
      return;
    }
    this.pages = Math.max(
      1,
      Math.ceil((flow.scrollWidth + this.colGap) / this.stride),
    );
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
  private show(page: number, preserveAnchor = false, fromScroll = false) {
    if (!this.flow || !this.viewport || !this.book) return;
    this.page = Math.max(0, Math.min(page, this.pages - 1));
    const scrolling = this.prefs.mode === 'scroll';
    if (scrolling) {
      if (!fromScroll) this.viewport.scrollTop = this.page * this.stride;
    } else
      this.flow.style.transform = `translateX(${-this.page * this.stride}px)`;
    const left = this.viewport.getBoundingClientRect().left + this.padX;
    let paragraph = 0,
      offset = 0;
    for (const [i, p] of Array.from(this.flow.children).entries()) {
      const node = p.firstChild;
      if (!node) continue;
      const range = document.createRange();
      range.selectNodeContents(p);
      if (
        !Array.from(range.getClientRects()).some((r) =>
          scrolling
            ? r.bottom > this.viewport!.getBoundingClientRect().top + this.padY
            : r.right > left && r.left < left + this.stride - this.colGap,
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
        if (
          scrolling
            ? range.getBoundingClientRect().bottom >
              this.viewport.getBoundingClientRect().top + this.padY
            : range.getBoundingClientRect().right > left
        )
          high = mid;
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
    const visibleStart =
      this.chapters[this.chapter].paragraphs
        .slice(0, paragraph)
        .reduce((n, p) => n + p.length, 0) + offset;
    let low = visibleStart,
      high = this.flow.textContent?.length ?? visibleStart;
    const viewportRect = this.viewport.getBoundingClientRect();
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const rect = offsetRange(
        this.flow,
        mid,
        mid + 1,
      )?.getBoundingClientRect();
      const beyond =
        rect &&
        (scrolling
          ? rect.top >= viewportRect.bottom - this.padY
          : rect.left >= left + this.stride - this.colGap);
      if (beyond) high = mid;
      else low = mid + 1;
    }
    this.callback?.({
      bookId: this.book.id,
      chapter: this.chapter,
      paragraph,
      navigation: this.jumping,
      offset,
      visibleStart,
      visibleEnd: Math.max(visibleStart + 1, low),
      snippet: this.chapters[this.chapter].paragraphs[paragraph]?.slice(
        offset,
        offset + 120,
      ),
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
  async goToFraction(fraction: number) {
    const target =
      Math.min(0.999999, Math.max(0, fraction)) * this.chapters.length;
    await this.goTo(Math.floor(target));
    this.show(Math.floor((target % 1) * this.pages));
  }
  chapterFractions() {
    return this.chapters.map((_, i) => i / this.chapters.length);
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
    this.unbindSelection?.();
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
    this.host?.replaceChildren();
  }
}
