import { existsSync, readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { DOMParser } from 'linkedom';
import { expect, test } from 'vitest';
import { parseBook } from '../import/parser';
import { textBlocks } from '../core/text';
import { albumChapters, mapParagraphIndex, ostMapSchema, sceneAt } from './ost';
// Opt-in check against the user's local book and map; nothing from them is committed.
// OST_BOOK=…/Passivki.epub OST_MAP=…/ost-album/chapters.json npx vitest run ostBook
const book = process.env.OST_BOOK;
const mapPath = process.env.OST_MAP;
test.skipIf(!book || !mapPath || !existsSync(book) || !existsSync(mapPath))(
  'every map chapter matches the book and paragraph counting',
  async () => {
    const bytes = new Uint8Array(readFileSync(book!));
    const map = ostMapSchema.parse(JSON.parse(readFileSync(mapPath!, 'utf8')));
    const parsed = await parseBook(bytes, 'epub', 'book.epub');
    const spine = parsed.chapters.map((c) => ({
      href: c.href,
      paragraphs: c.paragraphs.length,
    }));
    const chapters = albumChapters(map, { title: parsed.title }, spine)!;
    expect(chapters.size).toBe(map.chapters.length);
    const files = unzipSync(bytes, { filter: (e) => /\.x?html$/.test(e.name) });
    for (const [index, chapter] of chapters) {
      const doc = new DOMParser().parseFromString(
        new TextDecoder().decode(files[spine[index].href]),
        'text/xml',
      ) as unknown as Document;
      const blocks = textBlocks(doc.querySelector('body')!);
      expect(mapParagraphIndex(blocks, blocks.length)).toBe(chapter.paras);
    }
    const first = chapters.get(0)!;
    expect(first.paras).toBe(122);
    expect(
      [33, 34, 103, 104].map((p) => first.scenes[sceneAt(first, p)].p),
    ).toEqual([0, 34, 34, 104]);
  },
  120000,
);
