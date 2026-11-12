import type { ParsedBook } from '../core/model';
import { hash, normalize, textBlocks, words } from '../core/text';
/** Additional Foliate formats share its own section ordering with the renderer. */
export async function foliateMetadata(file: File): Promise<ParsedBook> {
  await customElements.whenDefined('foliate-view');
  const book = await (
    globalThis as unknown as {
      soundreaderMakeBook(file: File): Promise<{
        metadata?: { title?: string; author?: string | string[] };
        sections: { id?: string; load: () => Promise<string> }[];
        destroy?: () => void;
      }>;
    }
  ).soundreaderMakeBook(file);
  try {
    const chapters: ParsedBook['chapters'] = [];
    for (const [index, section] of book.sections.entries()) {
      const comic = /\.cbz$/i.test(file.name);
      const doc = comic
        ? undefined
        : new DOMParser().parseFromString(
            await (await fetch(await section.load())).text(),
            'text/html',
          );
      const paragraphs = doc
        ? textBlocks(doc.body)
            .map((p) => normalize(p.textContent ?? ''))
            .filter(Boolean)
        : [];
      chapters.push({
        index,
        title:
          doc?.querySelector('h1,h2,h3')?.textContent?.trim() ||
          `${comic ? 'Страница' : 'Раздел'} ${index + 1}`,
        href: String(section.id ?? index),
        paragraphs,
        hash: await hash(paragraphs.join('\n\n') || `${file.name}:${index}`),
        wordCount: paragraphs.reduce((sum, p) => sum + words(p), 0),
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (!chapters.length) throw new Error('В книге не найдено разделов.');
    const digest = await crypto.subtle.digest(
      'SHA-256',
      await file.arrayBuffer(),
    );
    return {
      title: String(book.metadata?.title || file.name.replace(/\.[^.]+$/, '')),
      author: Array.isArray(book.metadata?.author)
        ? book.metadata.author.join(', ')
        : String(book.metadata?.author ?? ''),
      chapters,
      hash: Array.from(new Uint8Array(digest), (v) =>
        v.toString(16).padStart(2, '0'),
      ).join(''),
    };
  } finally {
    book.destroy?.();
  }
}
