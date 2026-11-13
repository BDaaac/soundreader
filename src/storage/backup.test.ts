import 'fake-indexeddb/auto';
import { afterEach, expect, test, vi } from 'vitest';
import { db } from './repository';
import { exportBackup, restoreBackup } from './backup';
afterEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  vi.unstubAllGlobals();
});
test('portable backup omits API key by default and restores related records atomically', async () => {
  vi.stubGlobal('localStorage', { removeItem: vi.fn() });
  await db.books.put({
    id: 'b',
    title: 'Book',
    author: '',
    format: 'txt',
    fileName: 'b.txt',
    hash: 'h',
    importedAt: 1,
    chapterCount: 1,
  });
  await db.chapters.put({
    id: 'b:0',
    bookId: 'b',
    index: 0,
    title: 'One',
    href: '0',
    paragraphs: ['fixture'],
    hash: 'ch',
    wordCount: 1,
  });
  await db.settings.bulkPut([
    {
      key: 'analysis',
      value: { apiKey: 'fixture-key', enabled: true, consent: true },
    },
    { key: 'musicRoot', value: { handle: 'not-portable' } },
  ]);
  const copy = JSON.parse(await exportBackup());
  expect(JSON.stringify(copy)).not.toContain('fixture-key');
  expect(
    copy.settings.some((s: { key: string }) => s.key === 'musicRoot'),
  ).toBe(false);
  expect(await exportBackup(true)).toContain('fixture-key');
  await db.chapters.clear();
  await db.books.clear();
  expect(await restoreBackup(copy)).toBe(1);
  expect((await db.chapters.get('b:0'))?.paragraphs).toEqual(['fixture']);
  expect((await db.settings.get('analysis'))?.value).toMatchObject({
    enabled: false,
    consent: false,
  });
  copy.chapters[0].bookId = 'missing';
  await expect(restoreBackup(copy)).rejects.toThrow('связи');
  expect((await db.chapters.get('b:0'))?.bookId).toBe('b');
});
test('invalid backup shape cannot write any records', async () => {
  await expect(
    restoreBackup({ format: 'soundreader-backup', version: 999 }),
  ).rejects.toThrow();
  expect(await db.books.count()).toBe(0);
});

test('large derived chapter text is excluded while TXT and annotation colours survive backup', async () => {
  vi.stubGlobal('localStorage', { removeItem: vi.fn() });
  const book = {
    id: 'epub',
    title: 'Fixture',
    author: '',
    format: 'epub' as const,
    fileName: 'fixture.epub',
    hash: 'book',
    importedAt: 1,
    chapterCount: 1,
  };
  await db.books.bulkPut([book, { ...book, id: 'txt', format: 'txt' }]);
  await db.chapters.bulkPut(
    ['epub', 'txt'].map((bookId) => ({
      id: `${bookId}:0`,
      bookId,
      index: 0,
      title: 'One',
      href: '0',
      paragraphs: ['Text. '.repeat(10000)],
      hash: 'chapter',
      wordCount: 10000,
    })),
  );
  await db.annotations.put({
    id: 'quote',
    bookId: 'epub',
    kind: 'quote',
    chapter: 0,
    start: 0,
    end: 4,
    text: 'Text',
    note: 'Note',
    color: 'pink',
    createdAt: 1,
  });
  const json = await exportBackup();
  const copy = JSON.parse(json);
  expect(
    copy.chapters.find((c: { bookId: string }) => c.bookId === 'epub')
      .paragraphs,
  ).toEqual([]);
  expect(
    copy.chapters.find((c: { bookId: string }) => c.bookId === 'txt')
      .paragraphs[0].length,
  ).toBe(60000);
  await restoreBackup(copy);
  expect((await db.chapters.get('epub:0'))?.paragraphs[0].length).toBe(60000);
  await Promise.all(db.tables.map((t) => t.clear()));
  await restoreBackup(copy);
  expect((await db.chapters.get('epub:0'))?.paragraphs).toEqual([]);
  expect((await db.annotations.get('quote'))?.color).toBe('pink');
});
