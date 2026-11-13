import { z } from 'zod';
import { db } from './repository';
import { analysisSchema, sceneSchema } from '../analysis/schema';
import { schedulerSchema } from '../audio/scheduler';
import { playbackSchema } from '../music/engine';
const id = z.string().min(1).max(500);
const index = z.number().int().nonnegative();
const position = z
  .object({
    bookId: id,
    chapter: index,
    paragraph: index,
    updatedAt: z.number(),
    wpm: z.number(),
  })
  .passthrough();
const schema = z.object({
  format: z.literal('soundreader-backup'),
  version: z.literal(1),
  books: z.array(
    z
      .object({
        id,
        title: z.string(),
        author: z.string(),
        format: z.enum([
          'epub',
          'fb2',
          'txt',
          'fb2.zip',
          'mobi',
          'azw3',
          'cbz',
        ]),
        fileName: z.string(),
        hash: id,
        importedAt: z.number(),
        chapterCount: index,
      })
      .passthrough(),
  ),
  chapters: z.array(
    z.object({
      id,
      bookId: id,
      index,
      title: z.string(),
      href: z.string(),
      paragraphs: z.array(z.string()),
      hash: id,
      wordCount: index,
    }),
  ),
  positions: z.array(position),
  collections: z.array(
    z.object({ id, name: z.string().min(1), bookIds: z.array(id) }),
  ),
  annotations: z.array(
    z.object({
      id,
      bookId: id,
      kind: z.enum(['quote', 'bookmark']),
      chapter: index,
      start: index,
      end: index,
      text: z.string(),
      note: z.string(),
      createdAt: z.number(),
      cfi: z.string().optional(),
      color: z.enum(['gold', 'green', 'blue', 'pink']).optional(),
      position: position.optional(),
    }),
  ),
  analyses: z.array(
    z.object({
      key: id,
      data: analysisSchema,
      source: z.string(),
      createdAt: z.number(),
    }),
  ),
  scenes: z.array(
    z.object({ id, bookId: id, chapterId: id, data: sceneSchema }),
  ),
  settings: z.array(z.object({ key: id, value: z.unknown() })),
});
const portableSetting = (key: string) =>
  !key.startsWith('cover:') &&
  ![
    'musicRoot',
    'musicImported',
    'ostRoot',
    'lastBook',
    'pendingShare',
    'analysisStatus',
  ].includes(key);
export async function exportBackup(includeApiKey = false) {
  return db.transaction('r', db.tables, async () => {
    const result: Record<string, unknown> = {
      format: 'soundreader-backup',
      version: 1,
    };
    const textBooks = new Set(
      (await db.books.filter((b) => b.format === 'txt').toArray()).map(
        (b) => b.id,
      ),
    );
    for (const key of [
      'books',
      'chapters',
      'positions',
      'collections',
      'annotations',
      'analyses',
      'scenes',
      'settings',
    ])
      if (key === 'chapters') {
        const chapters: unknown[] = [];
        await db.chapters.each((c) => {
          chapters.push(textBooks.has(c.bookId) ? c : { ...c, paragraphs: [] });
        });
        result[key] = chapters;
      } else result[key] = await db.table(key).toArray();
    result.settings = (result.settings as { key: string; value: unknown }[])
      .filter((s) => portableSetting(s.key))
      .map((s) =>
        s.key === 'analysis' && !includeApiKey
          ? { ...s, value: { ...(s.value as object), apiKey: '' } }
          : s,
      );
    const json = JSON.stringify(result);
    if (new Blob([json]).size > 100_000_000)
      throw new Error(
        'Копия превышает 100 МБ. Уменьшите библиотеку TXT или экспортируйте её исходные файлы отдельно.',
      );
    return json;
  });
}
export async function restoreBackup(input: unknown) {
  const data = schema.parse(input);
  for (const setting of data.settings) {
    if (setting.key === 'reader')
      z.object({
        font: z.number().min(9).max(40).optional(),
        theme: z.enum(['light', 'sepia', 'dark', 'black']).optional(),
        lineHeight: z.number().min(1).max(3).optional(),
        margin: z.number().min(0).max(48).optional(),
        family: z.enum(['PT Serif', 'Literata', 'Golos Text']).optional(),
        align: z.enum(['left', 'justify']).optional(),
        wake: z.boolean().optional(),
        mode: z.enum(['pages', 'scroll']).optional(),
        weight: z.number().min(400).max(700).optional(),
        hyphenate: z.boolean().optional(),
        spread: z.boolean().optional(),
        volumeKeys: z.boolean().optional(),
        invertVolumeKeys: z.boolean().optional(),
        letterSpacing: z.number().min(-0.05).max(0.2).optional(),
      }).parse(setting.value);
    if (setting.key === 'analysis')
      z.object({
        apiKey: z.string().optional(),
        model: z.string().optional(),
        bulkModel: z.string().optional(),
        enabled: z.boolean().optional(),
        consent: z.boolean().optional(),
        rpm: z.number().positive().optional(),
        tpm: z.number().positive().optional(),
        rpd: z.number().positive().optional(),
        batchTokens: z.number().positive().optional(),
      }).parse(setting.value);
    if (setting.key === 'scheduler') schedulerSchema.parse(setting.value);
    if (setting.key === 'playback') playbackSchema.parse(setting.value);
    if (setting.key === 'completedBooks')
      z.array(z.string()).parse(setting.value);
  }
  const ids = new Set(data.books.map((b) => b.id));
  if (
    ids.size !== data.books.length ||
    [
      ...data.chapters,
      ...data.positions,
      ...data.annotations,
      ...data.scenes,
    ].some((row) => !ids.has(row.bookId)) ||
    data.collections.some((c) => c.bookIds.some((id) => !ids.has(id)))
  )
    throw new Error('Резервная копия содержит повреждённые связи книг.');
  await db.transaction('rw', db.tables, async () => {
    for (const book of data.books) {
      const existing = await db.books.get(book.id);
      if (existing && existing.hash !== book.hash)
        throw new Error('Идентификатор книги занят другим файлом.');
    }
    for (const key of [
      'books',
      'chapters',
      'positions',
      'collections',
      'annotations',
      'analyses',
      'scenes',
    ] as const)
      if (key === 'chapters') {
        for (const c of data.chapters) {
          const existing = await db.chapters.get(c.id);
          if (c.paragraphs.length || !existing?.paragraphs.length)
            await db.chapters.put(c);
        }
      } else await db.table(key).bulkPut(data[key]);
    for (const setting of data.settings.filter((s) => portableSetting(s.key))) {
      const value =
        setting.key === 'analysis'
          ? { ...(setting.value as object), enabled: false, consent: false }
          : setting.value;
      await db.settings.put({ key: setting.key, value });
    }
  });
  for (const book of data.books)
    localStorage.removeItem(`soundreader:position:${book.id}`);
  return data.books.length;
}
