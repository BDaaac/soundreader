import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { test, expect, afterEach, vi } from 'vitest';
import { Database, db, repository } from './repository';
import { library } from './library';
const book = {
  id: 'b',
  title: 'Book',
  author: 'Author',
  format: 'txt' as const,
  fileName: 'b.txt',
  hash: 'h',
  importedAt: 1,
  chapterCount: 1,
};
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(db.tables.map((t) => t.clear()));
  vi.unstubAllGlobals();
});
test('v1 upgrade preserves books, positions, analyses and settings', async () => {
  const name = 'migration-test';
  await Dexie.delete(name);
  const old = new Dexie(name);
  old.version(1).stores({
    books: 'id,hash,importedAt',
    chapters: 'id,bookId,[bookId+index]',
    positions: 'bookId',
    settings: 'key',
    analyses: 'key',
    scenes: 'id,bookId,chapterId',
    feedback: '++id,bookId',
    queue: 'key,bookId,status,priority,due',
  });
  await old.table('books').put(book);
  await old.table('positions').put({ bookId: 'b', chapter: 2 });
  await old.table('analyses').put({ key: 'analysis', data: { text: 'kept' } });
  await old
    .table('settings')
    .put({ key: 'analysis', value: { apiKey: 'fixture' } });
  old.close();
  const next = new Database(name);
  expect(await next.books.get('b')).toMatchObject({
    ...book,
    favourite: false,
    planned: false,
    readingSeconds: 0,
  });
  expect(await next.positions.get('b')).toMatchObject({ chapter: 2 });
  expect(await next.analyses.get('analysis')).toMatchObject({
    data: { text: 'kept' },
  });
  expect(await next.settings.get('analysis')).toMatchObject({
    value: { apiKey: 'fixture' },
  });
  expect(await next.annotations.count()).toBe(0);
  await next.delete();
});
test('collection rename retains membership, toggles are unique, deleting collection preserves book', async () => {
  await db.books.put(book);
  const id = await library.collection(' Sea ');
  await library.membership(id, 'b');
  await library.collection('Ocean', id);
  expect(await db.collections.get(id)).toEqual({
    id,
    name: 'Ocean',
    bookIds: ['b'],
  });
  await library.membership(id, 'b');
  expect((await db.collections.get(id))?.bookIds).toEqual([]);
  await library.membership(id, 'missing');
  expect((await db.collections.get(id))?.bookIds).toEqual([]);
  await db.collections.delete(id);
  expect(await db.books.get('b')).toEqual(book);
  await expect(library.collection('  ')).rejects.toThrow();
});
test('trash and restore retain chapters, position, notes and collection membership', async () => {
  await db.books.put(book);
  await db.positions.put({
    bookId: 'b',
    chapter: 0,
    paragraph: 1,
    updatedAt: 5,
    wpm: 250,
  });
  const id = await library.collection('Notes');
  await library.membership(id, 'b');
  const quote = await library.quote({
    bookId: 'b',
    chapter: 0,
    start: 4,
    end: 8,
    text: 'text',
    note: 'note',
  });
  await library.trash('b');
  expect((await db.books.get('b'))?.deletedAt).toBeGreaterThan(0);
  await library.restore('b');
  expect((await db.books.get('b'))?.deletedAt).toBeUndefined();
  expect(await db.annotations.get(quote.id)).toMatchObject({
    note: 'note',
    start: 4,
  });
  expect((await db.collections.get(id))?.bookIds).toEqual(['b']);
  expect((await db.positions.get('b'))?.paragraph).toBe(1);
});
test('bookmark toggles exact anchor and allows separate pages; quote notes survive reopening', async () => {
  const position = {
    bookId: 'b',
    chapter: 0,
    paragraph: 1,
    offset: 12,
    updatedAt: 1,
    wpm: 250,
  };
  await library.bookmark(position, 'chapter');
  await library.bookmark({ ...position, offset: 24 }, 'next');
  expect(await db.annotations.count()).toBe(2);
  await library.bookmark(position, 'chapter');
  expect(await db.annotations.count()).toBe(1);
  const quote = await library.quote({
    bookId: 'b',
    chapter: 0,
    cfi: 'epubcfi(/6/2)',
    start: 1,
    end: 4,
    text: 'abc',
    note: '',
  });
  await db.annotations.update(quote.id, { note: 'remember' });
  db.close();
  await db.open();
  expect(await db.annotations.get(quote.id)).toMatchObject({
    note: 'remember',
    cfi: 'epubcfi(/6/2)',
  });
  await db.annotations.delete(quote.id);
  expect(await db.annotations.get(quote.id)).toBeUndefined();
});

test('empty trash removes dependent records and orphan analyses but preserves shared caches', async () => {
  vi.stubGlobal('localStorage', { removeItem: vi.fn() });
  vi.spyOn(repository, 'removeBytes').mockResolvedValue();
  await db.books.bulkPut([book, { ...book, id: 'other' }]);
  const chapter = {
    id: 'b:0',
    bookId: 'b',
    index: 0,
    title: '',
    href: '',
    paragraphs: ['fixture'],
    hash: 'shared',
    wordCount: 1,
  };
  await db.chapters.bulkPut([
    chapter,
    { ...chapter, id: 'b:1', index: 1, hash: 'orphan' },
    { ...chapter, id: 'other:0', bookId: 'other' },
  ]);
  const shared = JSON.stringify(['shared', 'v', 'p', 'model']);
  const orphan = JSON.stringify(['orphan', 'v', 'p', 'model']);
  await db.analyses.bulkPut(
    [shared, orphan].map((key) => ({
      key,
      data: {},
      source: 'fixture',
      createdAt: 1,
    })),
  );
  const id = await library.collection('Shelf');
  await library.membership(id, 'b');
  await library.quote({
    bookId: 'b',
    chapter: 0,
    start: 0,
    end: 3,
    text: 'fix',
    note: '',
  });
  await library.trash('b');
  await library.purge('b');
  expect(await db.books.get('b')).toBeUndefined();
  expect(await db.annotations.count()).toBe(0);
  expect((await db.collections.get(id))?.bookIds).toEqual([]);
  expect(await db.analyses.get(orphan)).toBeUndefined();
  expect(await db.analyses.get(shared)).toBeDefined();
  expect(await db.books.get('other')).toBeDefined();
});
