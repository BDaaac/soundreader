import Dexie, { type Table } from 'dexie';
import type {
  Annotation,
  Book,
  Chapter,
  Collection,
  Position,
} from '../core/model';

export class Database extends Dexie {
  collections!: Table<Collection, string>;
  annotations!: Table<Annotation, string>;
  books!: Table<Book, string>;
  chapters!: Table<Chapter, string>;
  positions!: Table<Position, string>;
  settings!: Table<{ key: string; value: unknown }, string>;
  analyses!: Table<
    { key: string; data: unknown; source: string; createdAt: number },
    string
  >;
  scenes!: Table<
    { id: string; bookId: string; chapterId: string; data: unknown },
    string
  >;
  feedback!: Table<
    {
      id?: number;
      bookId: string;
      sceneId: string;
      signal: string;
      timestamp: number;
    },
    number
  >;
  queue!: Table<
    {
      key: string;
      chapterId: string;
      bookId: string;
      priority: number;
      attempts: number;
      due: number;
      model: string;
      status: 'pending' | 'done' | 'blocked';
      retrySingle?: boolean;
      transportFailures?: number;
      failure?: string;
      validationFailures: number;
    },
    string
  >;
  constructor(name = 'soundreader') {
    super(name);
    this.version(1).stores({
      books: 'id,hash,importedAt',
      chapters: 'id,bookId,[bookId+index]',
      positions: 'bookId',
      settings: 'key',
      analyses: 'key',
      scenes: 'id,bookId,chapterId',
      feedback: '++id,bookId',
      queue: 'key,bookId,status,priority,due',
    });
    this.version(2)
      .stores({
        books: 'id,hash,importedAt,deletedAt',
        collections: 'id,name,*bookIds',
        annotations: 'id,bookId,[bookId+kind],[bookId+chapter]',
      })
      .upgrade(async (tx) => {
        await tx
          .table('books')
          .toCollection()
          .modify((book: Book) => {
            book.favourite ??= false;
            book.planned ??= false;
            book.readingSeconds ??= 0;
          });
      });
  }
}
export const db = new Database();
export const repository = {
  async writeBytes(id: string, file: File) {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('books', { create: true });
    const handle = await dir.getFileHandle(id, { create: true });
    const writer = await handle.createWritable();
    try {
      await writer.write(file);
      await writer.close();
    } catch (e) {
      await writer.abort();
      throw e;
    }
  },
  async readBytes(book: Book) {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('books');
    const file = await (await dir.getFileHandle(book.id)).getFile();
    return new File([file], book.fileName);
  },
  async removeBytes(id: string) {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('books', { create: true });
    await dir.removeEntry(id).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === 'NotFoundError'))
        throw error;
    });
  },
  async import(book: Book, chapters: Chapter[], file: File) {
    await this.writeBytes(book.id, file);
    try {
      await db.transaction('rw', db.books, db.chapters, async () => {
        await db.books.add(book);
        await db.chapters.bulkAdd(chapters);
      });
    } catch (e) {
      await this.removeBytes(book.id);
      throw e;
    }
  },
  async setting<T>(key: string, fallback: T): Promise<T> {
    return ((await db.settings.get(key))?.value as T) ?? fallback;
  },
  async setSetting(key: string, value: unknown) {
    await db.settings.put({ key, value });
  },
  async savePosition(position: Position) {
    // Tiny synchronous crash journal: an immediate reload must not outrun a large IDB transaction.
    try {
      localStorage.setItem(
        `soundreader:position:${position.bookId}`,
        JSON.stringify(position),
      );
    } catch {
      /* IndexedDB remains the primary store. */
    }
    await db.transaction('rw', db.positions, async () => {
      const previous = await db.positions.get(position.bookId);
      await db.positions.put({
        ...position,
        wpm: previous?.wpm ?? position.wpm,
      });
    });
  },
  async readPosition(bookId: string): Promise<Position | undefined> {
    const saved = await db.positions.get(bookId);
    try {
      const text = localStorage.getItem(`soundreader:position:${bookId}`);
      if (!text) return saved;
      const journal = JSON.parse(text) as Position;
      if (
        journal.bookId === bookId &&
        Number.isInteger(journal.chapter) &&
        journal.chapter >= 0 &&
        Number.isInteger(journal.paragraph) &&
        journal.paragraph >= 0 &&
        Number.isFinite(journal.updatedAt) &&
        (!saved || journal.updatedAt > saved.updatedAt)
      )
        return { ...journal, wpm: saved?.wpm ?? journal.wpm };
    } catch {
      /* Ignore a damaged journal. */
    }
    return saved;
  },
};
