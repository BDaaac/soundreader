import type { Book, Format, ParsedBook } from '../core/model';
import { db, repository } from '../storage/repository';
export async function importBook(file: File): Promise<Book> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (!['epub', 'fb2', 'txt'].includes(ext ?? ''))
    throw new Error('Выберите EPUB, FB2 или TXT.');
  if (file.size > 100_000_000)
    throw new Error('Максимальный размер книги — 100 МБ.');
  const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), {
    type: 'module',
  });
  const bytes = await file.arrayBuffer();
  const parsed = await new Promise<ParsedBook>((resolve, reject) => {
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
  const existing = await db.books.where('hash').equals(parsed.hash).first();
  if (existing) return existing;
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
  };
  await repository.import(
    book,
    parsed.chapters.map((c) => ({ ...c, id: `${id}:${c.index}`, bookId: id })),
    file,
  );
  return book;
}
