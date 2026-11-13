import type { Annotation, Position } from '../core/model';
import { db, repository } from './repository';

export const library = {
  async collection(name: string, id: string = crypto.randomUUID()) {
    const clean = name.trim();
    if (!clean) throw new Error('Введите название коллекции.');
    await db.transaction('rw', db.collections, async () => {
      const old = await db.collections.get(id);
      await db.collections.put({
        id,
        name: clean,
        bookIds: old?.bookIds ?? [],
      });
    });
    return id;
  },
  async membership(id: string, bookId: string) {
    await db.transaction('rw', db.collections, db.books, async () => {
      const collection = await db.collections.get(id);
      if (!collection || !(await db.books.get(bookId))) return;
      await db.collections.update(id, {
        bookIds: collection.bookIds.includes(bookId)
          ? collection.bookIds.filter((b) => b !== bookId)
          : [...collection.bookIds, bookId],
      });
    });
  },
  async trash(bookId: string) {
    await db.books.update(bookId, { deletedAt: Date.now() });
    if ((await repository.setting('lastBook', '')) === bookId)
      await repository.setSetting('lastBook', '');
  },
  async restore(bookId: string) {
    await db.books.update(bookId, { deletedAt: undefined });
  },
  async purge(bookId: string) {
    if (!(await db.books.get(bookId))?.deletedAt) return;
    // Remove the file before its catalogue entry; failures leave a retryable trash item.
    await repository.removeBytes(bookId);
    await db.transaction(
      'rw',
      [
        db.books,
        db.chapters,
        db.positions,
        db.queue,
        db.scenes,
        db.settings,
        db.annotations,
        db.collections,
        db.feedback,
        db.analyses,
      ],
      async () => {
        const removedHashes = new Set(
          (await db.chapters.where('bookId').equals(bookId).toArray()).map(
            (c) => c.hash,
          ),
        );
        await db.books.delete(bookId);
        for (const table of [
          db.chapters,
          db.queue,
          db.scenes,
          db.annotations,
          db.feedback,
        ])
          await table.where('bookId').equals(bookId).delete();
        await db.positions.delete(bookId);
        const remainingHashes = new Set(
          (await db.chapters.toArray()).map((c) => c.hash),
        );
        await db.analyses
          .filter((row) => {
            try {
              const hash = JSON.parse(row.key)[0] as string;
              return removedHashes.has(hash) && !remainingHashes.has(hash);
            } catch {
              return false;
            }
          })
          .delete();
        await db.collections.toCollection().modify((c) => {
          c.bookIds = c.bookIds.filter((id) => id !== bookId);
        });
        await db.settings.bulkDelete([
          `cover:${bookId}`,
          `palette:${bookId}`,
          `played:${bookId}`,
        ]);
        const done = await repository.setting<string[]>('completedBooks', []);
        await repository.setSetting(
          'completedBooks',
          done.filter((id) => id !== bookId),
        );
      },
    );
    localStorage.removeItem(`soundreader:position:${bookId}`);
  },
  async quote(value: Omit<Annotation, 'id' | 'createdAt' | 'kind'>) {
    const annotation: Annotation = {
      ...value,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      kind: 'quote',
    };
    await db.annotations.add(annotation);
    return annotation;
  },
  async bookmark(position: Position, text: string) {
    await db.transaction('rw', db.annotations, async () => {
      const existing = await db.annotations
        .where('[bookId+kind]')
        .equals([position.bookId, 'bookmark'])
        .toArray();
      const same = existing.find((a) => samePage(a.position, position));
      if (same) await db.annotations.delete(same.id);
      else
        await db.annotations.add({
          id: crypto.randomUUID(),
          bookId: position.bookId,
          kind: 'bookmark',
          chapter: position.chapter,
          cfi: position.cfi,
          start: 0,
          end: 0,
          text,
          note: '',
          position,
          createdAt: Date.now(),
        });
    });
  },
};

export function samePage(a: Position | undefined, b: Position | undefined) {
  if (!a || !b || a.chapter !== b.chapter) return false;
  if (
    a.visibleStart !== undefined &&
    b.visibleStart !== undefined &&
    b.visibleEnd !== undefined
  )
    return a.visibleStart >= b.visibleStart && a.visibleStart < b.visibleEnd;
  return a.cfi && b.cfi
    ? a.cfi === b.cfi
    : a.paragraph === b.paragraph && (a.offset ?? 0) === (b.offset ?? 0);
}
export const fileSize = (bytes?: number) =>
  bytes === undefined
    ? 'Размер неизвестен'
    : bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} КБ`
      : `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
