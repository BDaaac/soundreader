import { unzip } from 'fflate';
import { ambientLibrarySchema, librarySchema } from '../music/contract';
import { db, repository } from '../storage/repository';

const MAX_BYTES = 1024 * 1024 * 1024;
const safePath = (path: string) =>
  !path.startsWith('/') &&
  !path.includes('\\') &&
  !path.includes(':') &&
  !/%2e|%2f|%5c/i.test(path) &&
  !path.split('/').some((p) => !p || p === '.' || p === '..');
export async function musicFiles(files: File[]): Promise<Map<string, Blob>> {
  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
    if (files[0].size > MAX_BYTES)
      throw new Error('Архив больше 1 ГБ. Выберите отдельные файлы.');
    const data = new Uint8Array(await files[0].arrayBuffer());
    let total = 0;
    let invalid = false;
    const entries = await new Promise<Record<string, Uint8Array>>(
      (resolve, reject) =>
        unzip(
          data,
          {
            filter: (entry) => {
              if (entry.name.endsWith('/')) return false;
              total += entry.originalSize;
              if (total > MAX_BYTES || !safePath(entry.name)) {
                invalid = true;
                return false;
              }
              return true;
            },
          },
          (error, result) =>
            error
              ? reject(new Error('Не удалось прочитать ZIP.'))
              : resolve(result),
        ),
    );
    if (invalid)
      throw new Error(
        'В архиве недопустимые пути или больше 1 ГБ распакованных данных.',
      );
    return new Map(
      Object.entries(entries).map(([path, bytes]) => [
        path,
        new Blob([new Uint8Array(bytes)]),
      ]),
    );
  }
  if (files.reduce((n, f) => n + f.size, 0) > MAX_BYTES)
    throw new Error('Выберите не больше 1 ГБ за один импорт.');
  const result = new Map<string, Blob>();
  for (const file of files) {
    const name = file.webkitRelativePath || file.name;
    if (!safePath(name) || result.has(name))
      throw new Error('В наборе есть одинаковые имена или недопустимые пути.');
    result.set(name, file);
  }
  return result;
}
export async function validateMusicFiles(entries: Map<string, Blob>) {
  const manifests = [...entries.keys()].filter(
    (p) => p === 'library.json' || p.endsWith('/library.json'),
  );
  if (manifests.length !== 1) throw new Error('Нужен один файл library.json.');
  const prefix = manifests[0].slice(0, -'library.json'.length);
  const ambient = entries.get(`${prefix}ambient.json`);
  if (!ambient)
    throw new Error('Добавьте ambient.json, даже если это пустой массив.');
  let tracks;
  let ambience;
  try {
    tracks = librarySchema.parse(
      JSON.parse(await entries.get(manifests[0])!.text()),
    );
    ambience = ambientLibrarySchema.parse(JSON.parse(await ambient.text()));
  } catch {
    throw new Error(
      'Проверьте library.json и ambient.json: метаданные не соответствуют формату библиотеки.',
    );
  }
  const result = new Map<string, Blob>([
    ['library.json', entries.get(manifests[0])!],
    ['ambient.json', ambient],
  ]);
  const pathsByName = new Map<string, Set<string>>();
  for (const track of [...tracks, ...ambience]) {
    const name = track.path.split('/').at(-1)!;
    const paths = pathsByName.get(name) ?? new Set<string>();
    paths.add(track.path);
    pathsByName.set(name, paths);
  }
  for (const track of [...tracks, ...ambience]) {
    let file = entries.get(`${prefix}${track.path}`);
    // Mobile multi-select provides basenames only; accept an unambiguous match.
    if (!file) {
      const name = track.path.split('/').at(-1)!;
      if ((pathsByName.get(name)?.size ?? 0) > 1)
        throw new Error(
          `Имя ${name} встречается в разных папках. Импортируйте ZIP с сохранением структуры.`,
        );
      const matches = [...entries].filter(([p]) => p === name);
      if (matches.length === 1) file = matches[0][1];
    }
    if (!file) throw new Error(`Не найден аудиофайл: ${track.path}`);
    if (!file.size) throw new Error(`Пустой аудиофайл: ${track.path}`);
    result.set(track.path, file);
  }
  return result;
}
export async function importMusic(files: File[]) {
  const entries = await validateMusicFiles(await musicFiles(files));
  const root = await navigator.storage.getDirectory();
  const name = `music-import-${crypto.randomUUID()}`;
  const dir = await root.getDirectoryHandle(name, { create: true });
  try {
    for (const [path, blob] of entries) {
      const parts = path.split('/');
      let target = dir;
      for (const part of parts.slice(0, -1))
        target = await target.getDirectoryHandle(part, { create: true });
      const file = await target.getFileHandle(parts.at(-1)!, { create: true });
      if ('createWritable' in file) {
        const writer = await file.createWritable();
        try {
          await writer.write(blob);
          await writer.close();
        } catch (e) {
          await writer.abort();
          throw e;
        }
      } else
        throw new Error(
          'Обновите браузер: запись в локальное хранилище недоступна.',
        );
    }
    // Activate only a fully written library. A failed import leaves the previous one intact.
    await db.transaction('rw', db.settings, async () => {
      await repository.setSetting('musicRoot', dir);
      await repository.setSetting('musicImported', true);
    });
  } catch (e) {
    await root.removeEntry(name, { recursive: true });
    throw e;
  }
}
