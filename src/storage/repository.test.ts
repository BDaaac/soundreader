import 'fake-indexeddb/auto';
import { test, expect, vi, afterEach } from 'vitest';
import { db, repository } from './repository';
afterEach(async () => {
  await db.positions.clear();
  vi.unstubAllGlobals();
});
test('position journal restores a newer locator even before IndexedDB commits', async () => {
  const saved = {
    bookId: 'book',
    chapter: 0,
    paragraph: 0,
    cfi: 'old',
    updatedAt: 1,
    wpm: 280,
  };
  await db.positions.put(saved);
  vi.stubGlobal('localStorage', {
    getItem: () =>
      JSON.stringify({
        ...saved,
        chapter: 4,
        paragraph: 5,
        cfi: 'new',
        updatedAt: 2,
        wpm: 250,
      }),
  });
  expect(await repository.readPosition('book')).toMatchObject({
    chapter: 4,
    paragraph: 5,
    cfi: 'new',
    wpm: 280,
  });
});
test('invalid journal cannot replace a valid IndexedDB position', async () => {
  const saved = {
    bookId: 'book',
    chapter: 2,
    paragraph: 1,
    updatedAt: 1,
    wpm: 250,
  };
  await db.positions.put(saved);
  vi.stubGlobal('localStorage', { getItem: () => '{broken' });
  expect(await repository.readPosition('book')).toEqual(saved);
});
