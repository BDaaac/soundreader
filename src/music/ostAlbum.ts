import { streamMusicZip } from '../ui/importMusic';
import { db, repository } from '../storage/repository';
import {
  albumLibrarySchema,
  ostMapSchema,
  summarize,
  type AlbumSummary,
  type AlbumTrack,
  type OstMap,
} from './ost';

const MANIFEST_BYTES = 8 * 1024 * 1024;
const PREFIX = 'ost-album-';
const normalize = (path: string) =>
  path.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
const manifestName = /(^|\/)(library|chapters)\.json$/;

interface Parsed {
  tracks: AlbumTrack[];
  map: OstMap;
  /** Album-relative destination → source path in the picked set. */
  sources: Map<string, string>;
}
/**
 * Validate both manifests and resolve every track file in the picked set.
 * `library.json` decides the album root; files outside it (player.html,
 * report.json) are ignored. Tracks without audio stay out of the album and are
 * reported as missing, so a partially rendered album still plays.
 */
export async function parseAlbum(
  entries: Map<string, Blob>,
): Promise<Parsed & { summary: AlbumSummary }> {
  const libraries = [...entries.keys()]
    .filter((p) => p === 'library.json' || p.endsWith('/library.json'))
    .sort((a, b) => a.length - b.length);
  if (!libraries.length) throw new Error('В альбоме нет library.json.');
  const prefix = libraries[0].slice(0, -'library.json'.length);
  const chapters =
    entries.get(`${prefix}chapters.json`) ??
    [...entries].find(([p]) => p.endsWith('chapters.json'))?.[1];
  if (!chapters) throw new Error('В альбоме нет chapters.json (карта сцен).');
  const library = entries.get(libraries[0])!;
  if (library.size > MANIFEST_BYTES || chapters.size > MANIFEST_BYTES)
    throw new Error('Файл карты или библиотеки больше 8 МБ.');
  let tracks: AlbumTrack[];
  let map: OstMap;
  try {
    tracks = albumLibrarySchema.parse(JSON.parse(await library.text()));
  } catch {
    throw new Error('library.json не похож на список треков альбома.');
  }
  try {
    map = ostMapSchema.parse(JSON.parse(await chapters.text()));
  } catch {
    throw new Error(
      'chapters.json не соответствует формату soundreader-ost-map/1.',
    );
  }
  const byName = new Map<string, string[]>();
  for (const path of entries.keys()) {
    const name = path.split('/').at(-1)!;
    byName.set(name, [...(byName.get(name) ?? []), path]);
  }
  const sources = new Map<string, string>();
  const present: AlbumTrack[] = [];
  // `approved: false` is a review note; the map is explicit, so every track stays playable.
  for (const track of tracks) {
    let source: string | undefined = `${prefix}${track.file}`;
    if (!entries.get(source)?.size) {
      // Phone multi-select gives basenames only; accept one unambiguous match.
      const matches = byName.get(track.file.split('/').at(-1)!) ?? [];
      source = matches.length === 1 ? matches[0] : undefined;
    }
    if (!source || !entries.get(source)?.size) continue;
    sources.set(track.file, source);
    present.push(track);
  }
  if (!present.length)
    throw new Error('Не найдено ни одного аудиофайла из library.json.');
  return { tracks: present, map, sources, summary: summarize(present, map) };
}

async function writerAt(dir: FileSystemDirectoryHandle, path: string) {
  const parts = path.split('/');
  for (const part of parts.slice(0, -1))
    dir = await dir.getDirectoryHandle(part, { create: true });
  return (
    await dir.getFileHandle(parts.at(-1)!, { create: true })
  ).createWritable();
}
const withLock = <T>(work: () => Promise<T>) =>
  navigator.locks
    ? navigator.locks.request('soundreader-ost-import', work)
    : work();

/** First ZIP pass keeps only the manifests; audio sizes are counted, never buffered. */
async function inspectZip(
  file: File,
  onProgress?: (done: number, total: number) => void,
) {
  const entries = new Map<string, Blob>();
  await streamMusicZip(
    file,
    async (path) => {
      const manifest = manifestName.test(path);
      let size = 0;
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      return {
        write: async (data) => {
          size += data.length;
          if (manifest) {
            if (size > MANIFEST_BYTES)
              throw new Error('Файл карты или библиотеки больше 8 МБ.');
            chunks.push(data);
          }
        },
        close: async () => {
          entries.set(
            path,
            manifest ? new Blob(chunks) : new Blob(size ? ['x'] : []),
          );
        },
        abort: async () => {},
      };
    },
    onProgress,
  );
  return entries;
}

/** Import an album folder (webkitdirectory), loose files, or a ZIP into OPFS. */
export type ImportProgress = {
  phase: 'read' | 'write';
  done: number;
  total: number;
};
export function importAlbum(
  files: File[],
  onProgress?: (progress: ImportProgress) => void,
) {
  return withLock(async () => {
    const zip =
      files.length === 1 && /\.zip$/i.test(files[0].name)
        ? files[0]
        : undefined;
    const entries = new Map<string, Blob>();
    if (zip)
      for (const [p, b] of await inspectZip(zip, (done, total) =>
        onProgress?.({ phase: 'read', done, total }),
      ))
        entries.set(p, b);
    else
      for (const file of files) {
        const path = normalize(file.webkitRelativePath || file.name);
        if (!entries.has(path)) entries.set(path, file);
      }
    const parsed = await parseAlbum(entries);
    const root = await navigator.storage.getDirectory();
    const name = `${PREFIX}${crypto.randomUUID()}`;
    const dir = await root.getDirectoryHandle(name, { create: true });
    try {
      const write = async (path: string, blob: Blob) => {
        const writer = await writerAt(dir, path);
        await blob.stream().pipeTo(writer);
      };
      await write(
        'library.json',
        new Blob([JSON.stringify(parsed.tracks)], { type: 'application/json' }),
      );
      await write(
        'chapters.json',
        new Blob([JSON.stringify(parsed.map)], { type: 'application/json' }),
      );
      if (zip) {
        const destinations = new Map<string, string[]>();
        for (const [dest, source] of parsed.sources)
          destinations.set(source, [...(destinations.get(source) ?? []), dest]);
        await streamMusicZip(
          zip,
          async (source) => {
            const writers = await Promise.all(
              (destinations.get(source) ?? []).map((p) => writerAt(dir, p)),
            );
            return {
              write: async (data) => {
                for (const w of writers) await w.write(data);
              },
              close: async () => {
                for (const w of writers) await w.close();
              },
              abort: async () => {
                await Promise.allSettled(writers.map((w) => w.abort()));
              },
            };
          },
          (done, total) => onProgress?.({ phase: 'write', done, total }),
        );
      } else {
        let done = 0;
        const total = [...parsed.sources.values()].reduce(
          (n, source) => n + (entries.get(source)?.size ?? 0),
          0,
        );
        for (const [dest, source] of parsed.sources) {
          await write(dest, entries.get(source)!);
          done += entries.get(source)!.size;
          onProgress?.({ phase: 'write', done, total });
        }
      }
      await db.transaction('rw', db.settings, () =>
        repository.setSetting('ostRoot', dir),
      );
    } catch (error) {
      await root.removeEntry(name, { recursive: true }).catch(() => {});
      throw error;
    }
    await sweep(dir).catch(() => {});
    return parsed.summary;
  });
}
/** Remove superseded or interrupted album copies, never the active one. */
async function sweep(active?: FileSystemDirectoryHandle) {
  const root = await navigator.storage.getDirectory();
  for await (const [name, handle] of root.entries())
    if (
      handle.kind === 'directory' &&
      name.startsWith(PREFIX) &&
      (!active || !(await handle.isSameEntry(active)))
    )
      await root.removeEntry(name, { recursive: true });
}

/** The imported album: manifests in memory, audio read lazily from OPFS. */
export class OstAlbum {
  tracks: AlbumTrack[] = [];
  byId = new Map<string, AlbumTrack>();
  map?: OstMap;
  summary?: AlbumSummary;
  private root?: FileSystemDirectoryHandle;
  get loaded() {
    return !!this.map;
  }
  async restore() {
    const root = await repository.setting<
      FileSystemDirectoryHandle | undefined
    >('ostRoot', undefined);
    if (!root) {
      this.reset();
      return false;
    }
    const read = async (name: string) =>
      JSON.parse(
        await (await (await root.getFileHandle(name)).getFile()).text(),
      ) as unknown;
    const tracks = albumLibrarySchema.parse(await read('library.json'));
    const map = ostMapSchema.parse(await read('chapters.json'));
    this.root = root;
    this.tracks = tracks;
    this.byId = new Map(tracks.map((t) => [t.id, t]));
    this.map = map;
    this.summary = summarize(tracks, map);
    return true;
  }
  async read(path: string) {
    if (!this.root) throw new Error('Альбом не загружен.');
    const parts = path.split('/');
    if (parts.some((p) => !p || p === '.' || p === '..'))
      throw new Error('Недопустимый путь.');
    let dir = this.root;
    for (const part of parts.slice(0, -1))
      dir = await dir.getDirectoryHandle(part);
    return (await dir.getFileHandle(parts.at(-1)!)).getFile();
  }
  async clear() {
    this.reset();
    await repository.setSetting('ostRoot', undefined);
    await withLock(() => sweep());
  }
  private reset() {
    this.root = undefined;
    this.tracks = [];
    this.byId = new Map();
    this.map = undefined;
    this.summary = undefined;
  }
}
export const ostAlbum = new OstAlbum();
