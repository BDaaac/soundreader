import { type Database, db } from '../storage/repository';
import { validateArchive } from './archive';
import { cacheKey } from './analyzer';
import { defaultAnalysisSettings, type AnalysisSettings } from './queue';
export async function importAnalysisArchive(
  value: unknown,
  bookId: string,
  database: Database = db,
) {
  const book = await database.books.get(bookId);
  if (!book) throw new Error('Сначала импортируйте книгу.');
  const chapters = await database.chapters
    .where('bookId')
    .equals(bookId)
    .toArray();
  const archive = validateArchive(value, book.hash, chapters);
  await database.transaction(
    'rw',
    database.analyses,
    database.scenes,
    database.queue,
    database.settings,
    async () => {
      for (const row of archive.sections) {
        const chapter = chapters.find((c) => c.index === row.section - 1)!;
        const key = cacheKey(chapter.hash, archive.model);
        await database.analyses.put({
          key,
          data: row.analysis,
          source: 'gemini',
          createdAt: Date.now(),
        });
        await database.scenes.where('chapterId').equals(chapter.id).delete();
        await database.scenes.bulkPut(
          row.analysis.scenes.map((scene) => ({
            id: key + ':' + scene.scene_id,
            chapterId: chapter.id,
            bookId,
            data: scene,
          })),
        );
        await database.queue.put({
          key,
          chapterId: chapter.id,
          bookId,
          model: archive.model,
          status: 'done',
          attempts: 0,
          validationFailures: 0,
          priority: chapter.index,
          due: 0,
        });
      }
      const saved = (await database.settings.get('analysis'))?.value as
        AnalysisSettings | undefined;
      await database.settings.put({
        key: 'analysis',
        value: {
          ...defaultAnalysisSettings,
          ...saved,
          bulkModel: archive.model,
          enabled: false,
        },
      });
      await database.settings.put({
        key: 'analysisStatus',
        value:
          'Импортировано разделов: ' +
          archive.sections.length +
          '. Автоанализ выключен; результаты доступны без запросов.',
      });
    },
  );
  return archive.sections.length;
}
