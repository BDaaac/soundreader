import {
  ambientLibrarySchema,
  librarySchema,
  eligible,
  type AmbientTrack,
  type LibraryTrack,
} from './contract';
import type {
  AudioSource,
  AudioQuery,
  ResolvedTrack,
  TrackMetadata,
} from '../audio/source';
import { repository } from '../storage/repository';
export type Directory = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
};
export class LocalLibraryAudioSource implements AudioSource {
  readonly id = 'local-library';
  readonly displayName = 'Локальная библиотека';
  readonly capabilities = {
    playbackMode: 'file' as const,
    canCrossfade: true,
    offlineCacheAllowed: true,
    backgroundPlaybackAllowed: true,
    requiresNetwork: false,
    requiresApiKey: false,
  };
  tracks: LibraryTrack[] = [];
  ambient: AmbientTrack[] = [];
  private root?: Directory;
  private urls = new Map<string, string>();
  async pick() {
    const picker = (
      window as unknown as { showDirectoryPicker?: () => Promise<Directory> }
    ).showDirectoryPicker;
    if (!picker)
      throw new Error('Выбор папки доступен в Chromium (Chrome / Edge).');
    const handle = await picker();
    await this.load(handle);
    await repository.setSetting('musicRoot', handle);
    await repository.setSetting('musicImported', false);
  }
  async restore(request = false) {
    const handle = await repository.setting<Directory | undefined>(
      'musicRoot',
      undefined,
    );
    if (!handle) return false;
    // OPFS handles on Safari do not expose the external-file permission API.
    const imported = await repository.setting('musicImported', false);
    const permission = imported
      ? 'granted'
      : request
        ? await handle.requestPermission({ mode: 'read' })
        : await handle.queryPermission({ mode: 'read' });
    if (permission !== 'granted') return false;
    await this.load(handle);
    return true;
  }
  async load(root: Directory) {
    const read = async (name: string) =>
      JSON.parse(
        await (await (await root.getFileHandle(name)).getFile()).text(),
      ) as unknown;
    const tracks = librarySchema.parse(await read('library.json'));
    const ambient = ambientLibrarySchema.parse(await read('ambient.json'));
    this.destroy();
    this.root = root;
    this.tracks = tracks.filter(eligible);
    this.ambient = ambient.filter(eligible);
  }
  async read(path: string) {
    if (!this.root) throw new Error('Подключите папку музыки.');
    if (
      path.startsWith('/') ||
      path.includes('\\') ||
      path.includes(':') ||
      path.split('/').some((p) => p === '..' || p === '.' || !p)
    )
      throw new Error('Недопустимый путь.');
    const parts = path.split('/');
    let dir: FileSystemDirectoryHandle = this.root;
    for (const name of parts.slice(0, -1))
      dir = await dir.getDirectoryHandle(name);
    return (await dir.getFileHandle(parts[parts.length - 1])).getFile();
  }
  async search(q: AudioQuery) {
    return this.tracks
      .filter((t) => !q.instrumentalOnly || !t.vocals)
      .slice(0, q.limit)
      .map((t) => ({
        trackRef: t.id,
        title: t.title,
        artist: t.artist,
        durationSec: t.duration,
        tags: [t.cue, t.setting],
        metadata: {
          licence: t.license,
          instrumental: !t.vocals,
          available: true,
          attribution: t.attribution ?? undefined,
        },
      }));
  }
  async resolve(trackRef: string): Promise<ResolvedTrack> {
    const track = this.tracks.find((t) => t.id === trackRef);
    if (!track) throw new Error('Трек отсутствует или не прошёл проверку.');
    let url = this.urls.get(trackRef);
    if (!url) {
      url = URL.createObjectURL(await this.read(track.path));
      this.urls.set(trackRef, url);
    }
    return { trackRef, url };
  }
  async getMetadata(trackRef: string): Promise<TrackMetadata> {
    const track = this.tracks.find((t) => t.id === trackRef);
    return {
      licence: track?.license ?? 'unknown',
      instrumental: !track?.vocals,
      available: !!track,
      attribution: track?.attribution ?? undefined,
    };
  }
  destroy() {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
    this.root = undefined;
    this.tracks = [];
    this.ambient = [];
  }
}
export const musicLibrary = new LocalLibraryAudioSource();
