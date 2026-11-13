import { Unzip, UnzipInflate } from 'fflate';
import { ambientLibrarySchema, librarySchema } from '../music/contract';
import { db, repository } from '../storage/repository';

const MAX_BYTES = 1024 * 1024 * 1024;
const ZIP_CHUNK = 256 * 1024;
const safePath = (path: string) =>
  !path.startsWith('/') &&
  !path.includes('\\') &&
  !path.includes(':') &&
  !/%2e|%2f|%5c/i.test(path) &&
  !path.split('/').some((p) => !p || p === '.' || p === '..');
export async function musicFiles(files: File[]): Promise<Map<string, Blob>> {
  if (files.reduce((n, f) => n + f.size, 0) > MAX_BYTES)
    throw new Error('Выберите не больше 1 ГБ за один импорт.');
  const result = new Map<string, Blob>();
  for (const file of files) {
    const name = normalizePath(file.webkitRelativePath || file.name);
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
  if (
    ambient.size > 8 * 1024 * 1024 ||
    entries.get(manifests[0])!.size > 8 * 1024 * 1024
  )
    throw new Error('Файл метаданных больше 8 МБ.');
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
const normalizePath = (path: string) => path.replace(/^(\.\/)+/, '');
type Sink = {
  write: (data: Uint8Array<ArrayBuffer>) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
};
/** A 256 KiB compressed input window, with write backpressure after every push. */
export async function streamMusicZip(
  file: File,
  open: (path: string) => Promise<Sink>,
  onProgress?: (readBytes: number, totalBytes: number) => void,
) {
  if (file.size > MAX_BYTES)
    throw new Error('Архив больше 1 ГБ. Выберите отдельные файлы.');
  const names = new Set<string>();
  const streams: {
    sink: Promise<Sink>;
    pending: Promise<void>;
    ended: boolean;
  }[] = [];
  let total = 0;
  let failure: unknown;
  const unzip = new Unzip((entry) => {
    const path = normalizePath(entry.name.replaceAll('\\', '/'));
    if (!safePath(path.replace(/\/$/, '')) || names.has(path)) {
      failure = new Error('В архиве одинаковые имена или недопустимые пути.');
      return;
    }
    if (names.size >= 10000) {
      failure = new Error('В архиве больше 10000 файлов.');
      return;
    }
    names.add(path);
    if (path.endsWith('/')) return;
    const state = {
      sink: open(path),
      pending: Promise.resolve(),
      ended: false,
    };
    // Attach a handler immediately: OPFS open can reject before decompression ends.
    state.pending = state.sink.then(() => {});
    streams.push(state);
    entry.ondata = (error, data, final) => {
      if (error) {
        failure = error;
        return;
      }
      total += data.byteLength;
      if (total > MAX_BYTES) {
        failure = new Error('В архиве больше 1 ГБ распакованных данных.');
        return;
      }
      state.pending = state.pending.then(async () => {
        const sink = await state.sink;
        if (data.length) await sink.write(data as Uint8Array<ArrayBuffer>);
        if (final) {
          await sink.close();
          state.ended = true;
        }
      });
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  try {
    // Blob slices bound input even when a browser stream yields very large chunks.
    for (let offset = 0; offset < file.size; offset += ZIP_CHUNK) {
      unzip.push(
        new Uint8Array(
          await file.slice(offset, offset + ZIP_CHUNK).arrayBuffer(),
        ),
        false,
      );
      onProgress?.(Math.min(offset + ZIP_CHUNK, file.size), file.size);
      await Promise.all(streams.map((s) => s.pending));
      if (failure) throw failure;
    }
    unzip.push(new Uint8Array(), true);
    await Promise.all(streams.map((s) => s.pending));
    if (failure) throw failure;
    if (!streams.length || streams.some((s) => !s.ended))
      throw new Error('Неполный ZIP.');
  } catch (error) {
    await Promise.allSettled(
      streams.map(async (s) => {
        const sink = await s.sink;
        if (!s.ended) await sink.abort();
      }),
    );
    throw error instanceof Error
      ? error
      : new Error('Не удалось прочитать ZIP.');
  }
}
async function writerAt(dir: FileSystemDirectoryHandle, path: string) {
  const parts = path.split('/');
  for (const part of parts.slice(0, -1))
    dir = await dir.getDirectoryHandle(part, { create: true });
  const file = await dir.getFileHandle(parts.at(-1)!, { create: true });
  return file.createWritable();
}
let importing = false;
/** Sweep interrupted and superseded imports, never the active library. */
let sweeping: Promise<void> | undefined;
function withMusicLock<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks
    ? navigator.locks.request('soundreader-music-import', work)
    : work();
}
export function cleanupMusicImports(): Promise<void> {
  return (sweeping ??= withMusicLock(sweepMusicImports).finally(() => {
    sweeping = undefined;
  }));
}
async function sweepMusicImports() {
  if (importing) return;
  const root = await navigator.storage.getDirectory();
  const active = await repository.setting<
    FileSystemDirectoryHandle | undefined
  >('musicRoot', undefined);
  for await (const [name, handle] of root.entries()) {
    if (importing) return;
    if (
      handle.kind === 'directory' &&
      name.startsWith('music-import-') &&
      (!active || !(await handle.isSameEntry(active)))
    )
      await root.removeEntry(name, { recursive: true });
  }
}
/** First pass retains only the two small manifests; audio is counted, never buffered. */
async function inspectMusicZip(file: File) {
  const entries = new Map<string, Blob>();
  let manifests = 0;
  await streamMusicZip(file, async (path) => {
    const metadata = /(^|\/)(library|ambient)\.json$/.test(path);
    if (metadata && ++manifests > 2)
      throw new Error('Нужны одна library.json и одна ambient.json.');
    let size = 0;
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    return {
      write: async (data) => {
        size += data.length;
        if (metadata) {
          if (size > 8 * 1024 * 1024)
            throw new Error('Файл метаданных больше 8 МБ.');
          chunks.push(data);
        }
      },
      close: async () => {
        entries.set(
          path,
          metadata ? new Blob(chunks) : new Blob(size ? ['x'] : []),
        );
      },
      abort: async () => {},
    };
  });
  const validated = await validateMusicFiles(entries);
  const sourceByBlob = new Map(
    [...entries].map(([path, blob]) => [blob, path]),
  );
  const destinations = new Map<string, string[]>();
  for (const [path, blob] of validated) {
    const source = sourceByBlob.get(blob)!;
    destinations.set(source, [...(destinations.get(source) ?? []), path]);
  }
  return destinations;
}
export async function importMusic(files: File[]) {
  await sweeping?.catch(() => {});
  return withMusicLock(() => writeMusicImport(files));
}
async function writeMusicImport(files: File[]) {
  if (importing) throw new Error('Дождитесь завершения импорта.');
  importing = true;
  const name = `music-import-${crypto.randomUUID()}`;
  let root: FileSystemDirectoryHandle | undefined;
  try {
    const zip =
      files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')
        ? files[0]
        : undefined;
    const destinations = zip ? await inspectMusicZip(zip) : undefined;
    const entries = zip
      ? undefined
      : await validateMusicFiles(await musicFiles(files));
    root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(name, { create: true });
    if (zip && destinations) {
      await streamMusicZip(zip, async (source) => {
        const writers = await Promise.all(
          (destinations.get(source) ?? []).map((path) => writerAt(dir, path)),
        );
        return {
          write: async (data) => {
            for (const writer of writers) await writer.write(data);
          },
          close: async () => {
            for (const writer of writers) await writer.close();
          },
          abort: async () => {
            await Promise.allSettled(writers.map((w) => w.abort()));
          },
        };
      });
    } else if (entries)
      for (const [path, blob] of entries) {
        const writer = await writerAt(dir, path);
        await blob.stream().pipeTo(writer);
      }
    await db.transaction('rw', db.settings, async () => {
      await repository.setSetting('musicRoot', dir);
      await repository.setSetting('musicImported', true);
    });
  } catch (e) {
    await root?.removeEntry(name, { recursive: true }).catch(() => {});
    throw e;
  } finally {
    importing = false;
  }
  await sweepMusicImports().catch(() => {});
}
