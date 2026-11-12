import { unzipSync } from 'fflate';
import { DOMParser } from 'linkedom';
import {
  decodeText,
  hash,
  normalize,
  splitTxt,
  textBlocks,
  words,
} from '../core/text';
import type { Format, ParsedBook } from '../core/model';
// LinkeDOM implements the query APIs used here; browser-only DOM members are not accessed.
const xml = (text: string) =>
  new DOMParser().parseFromString(text, 'text/xml') as unknown as Document;
const all = (root: ParentNode, name: string) =>
  Array.from(root.querySelectorAll('*')).filter(
    (e) => e.localName.split(':').pop() === name,
  );
const txt = (root: ParentNode, name: string) =>
  normalize(all(root, name)[0]?.textContent ?? '');
function path(base: string, relative: string) {
  const url = new URL(relative, `https://book.invalid/${base}`);
  return decodeURIComponent(url.pathname.slice(1));
}
function extract(root: ParentNode) {
  const blocks = textBlocks(root);
  return blocks.length
    ? blocks.map((e) => normalize(e.textContent ?? ''))
    : [normalize((root as Element).textContent ?? '')].filter(Boolean);
}
export async function parseBook(
  bytes: Uint8Array,
  format: Format,
  fileName: string,
): Promise<ParsedBook> {
  if (format === 'fb2.zip') {
    const entries = unzipSync(bytes, {
      filter: (e) => /\.fb2$/i.test(e.name) && e.originalSize < 100_000_000,
    });
    const entry = Object.values(entries)[0];
    if (!entry) throw new Error('В архиве не найден FB2.');
    const parsed = await parseBook(entry, 'fb2', fileName);
    return parsed;
  }
  let title = fileName.replace(/\.[^.]+$/, ''),
    author = '';
  let series: string | undefined;
  const raw: { title: string; href: string; paragraphs: string[] }[] = [];
  if (format === 'txt')
    raw.push(
      ...splitTxt(decodeText(bytes)).map((c, i) => ({ ...c, href: String(i) })),
    );
  else if (format === 'epub') {
    const entries = unzipSync(bytes, {
      filter: (e) =>
        e.originalSize < 50_000_000 &&
        /\.(xml|opf|ncx|xhtml|html|htm)$/i.test(e.name),
    });
    const read = (name: string) => {
      if (!entries[name])
        throw new Error('В EPUB отсутствует обязательный раздел.');
      return decodeText(entries[name]);
    };
    const container = xml(read('META-INF/container.xml'));
    const opfPath = all(container, 'rootfile')[0]?.getAttribute('full-path');
    if (!opfPath) throw new Error('Не найдено содержимое EPUB.');
    const opf = xml(read(opfPath));
    title = txt(opf, 'title') || title;
    author = txt(opf, 'creator');
    series =
      all(opf, 'meta')
        .find((el) => el.getAttribute('name') === 'calibre:series')
        ?.getAttribute('content') ??
      all(opf, 'meta').find(
        (el) => el.getAttribute('property') === 'belongs-to-collection',
      )?.textContent ??
      undefined;
    const items = all(opf, 'item');
    const toc = new Map<string, string>();
    const nav = items.find((e) =>
      e.getAttribute('properties')?.split(' ').includes('nav'),
    );
    if (nav) {
      const navPath = path(opfPath, nav.getAttribute('href')!);
      for (const a of all(xml(read(navPath)), 'a')) {
        const href = a.getAttribute('href');
        if (href) {
          const p = path(navPath, href);
          if (!toc.has(p)) toc.set(p, normalize(a.textContent ?? ''));
        }
      }
    }
    const ncx = items.find(
      (e) => e.getAttribute('media-type') === 'application/x-dtbncx+xml',
    );
    if (ncx) {
      const np = path(opfPath, ncx.getAttribute('href')!);
      for (const point of all(xml(read(np)), 'navPoint')) {
        const href = all(point, 'content')[0]?.getAttribute('src');
        if (href) {
          const p = path(np, href);
          if (!toc.has(p)) toc.set(p, txt(point, 'text'));
        }
      }
    }
    for (const ref of all(opf, 'itemref')) {
      const item = items.find(
        (e) => e.getAttribute('id') === ref.getAttribute('idref'),
      );
      if (!item) throw new Error('Повреждён порядок глав EPUB.');
      const href = path(opfPath, item.getAttribute('href')!);
      const doc = xml(read(href));
      const body = all(doc, 'body')[0] ?? doc.documentElement;
      raw.push({
        title:
          toc.get(href) ||
          normalize(body.querySelector('h1,h2,h3')?.textContent ?? '') ||
          `Раздел ${raw.length + 1}`,
        href,
        paragraphs: extract(body),
      });
    }
  } else {
    const doc = xml(decodeText(bytes));
    title = txt(doc, 'book-title') || title;
    series = all(doc, 'sequence')[0]?.getAttribute('name') ?? undefined;
    author = all(doc, 'author')
      .slice(0, 1)
      .map((e) =>
        [txt(e, 'first-name'), txt(e, 'last-name')].filter(Boolean).join(' '),
      )
      .join(', ');
    const bodies = all(doc, 'body');
    for (const [bi, body] of bodies.entries()) {
      const sections = bi === 0 ? Array.from(body.children) : [body];
      for (const section of sections)
        raw.push({
          title: txt(section, 'title') || `Раздел ${raw.length + 1}`,
          href: String(raw.length),
          paragraphs: extract(section),
        });
    }
  }
  if (!raw.length || !raw.some((c) => c.paragraphs.length))
    throw new Error(
      'В книге не найден текст. Защищённые DRM книги не поддерживаются.',
    );
  const chapters = await Promise.all(
    raw.map(async (c, index) => ({
      ...c,
      index,
      hash: await hash(c.paragraphs.join('\n\n')),
      wordCount: c.paragraphs.reduce((n, p) => n + words(p), 0),
    })),
  );
  return {
    title,
    author,
    series,
    chapters,
    hash: await hash(chapters.map((c) => c.hash).join('\n')),
  };
}
