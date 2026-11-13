import type { Book, Format, ParsedBook } from '../core/model';
import { db, repository } from '../storage/repository';
import { foliateMetadata } from './foliateMetadata';
export async function importBook(file: File): Promise<Book> {
  const ext = /\.fb2\.zip$/i.test(file.name)
    ? 'fb2.zip'
    : file.name.split('.').pop()?.toLowerCase();
  if (
    !['epub', 'fb2', 'txt', 'fb2.zip', 'mobi', 'azw3', 'cbz'].includes(
      ext ?? '',
    )
  )
    throw new Error(
      'Выберите EPUB, FB2, FB2.ZIP, MOBI, AZW3, CBZ или TXT. PDF пока не поддерживается.',
    );
  if (file.size > 100_000_000)
    throw new Error('Максимальный размер книги — 100 МБ.');
  const parse = async () => {
    const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), {
      type: 'module',
    });
    const bytes = await file.arrayBuffer();
    return await new Promise<ParsedBook>((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.terminate();
        reject(new Error('Обработка книги заняла слишком много времени.'));
      }, 120000);
      worker.onmessage = (e) => {
        clearTimeout(timer);
        worker.terminate();
        if (e.data.ok) resolve(e.data.data);
        else reject(new Error(e.data.error));
      };
      worker.onerror = () => {
        clearTimeout(timer);
        worker.terminate();
        reject(new Error('Ошибка обработки книги.'));
      };
      worker.postMessage({ bytes, format: ext, name: file.name }, [bytes]);
    });
  };
  const parsed = ['mobi', 'azw3', 'cbz'].includes(ext!)
    ? await foliateMetadata(file)
    : await parse();
  const existing = await db.books
    .where('hash')
    .equals(parsed.hash)
    .filter((b) => b.format === ext)
    .first();
  if (existing) {
    await repository.writeBytes(existing.id, file);
    await db.chapters.bulkPut(
      parsed.chapters.map((c) => ({
        ...c,
        id: `${existing.id}:${c.index}`,
        bookId: existing.id,
      })),
    );
    if (existing.deletedAt)
      await db.books.update(existing.id, { deletedAt: undefined });
    return { ...existing, deletedAt: undefined };
  }
  const id = crypto.randomUUID();
  const book: Book = {
    id,
    title: parsed.title,
    author: parsed.author,
    format: ext as Format,
    fileName: file.name,
    hash: parsed.hash,
    importedAt: Date.now(),
    chapterCount: parsed.chapters.length,
    fileSize: file.size,
    series: parsed.series,
  };
  await repository.import(
    book,
    parsed.chapters.map((c) => ({ ...c, id: `${id}:${c.index}`, bookId: id })),
    file,
  );
  return book;
}
