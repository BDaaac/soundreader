import { cleanupMusicImports } from '../ui/importMusic';
import type { Scene } from '../analysis/schema';
import { repository } from '../storage/repository';
import {
  defaults,
  lookAhead,
  type SchedulerParams,
  type SchedulerState,
} from '../audio/scheduler';
import { AudioEngine, playbackDefaults, type PlaybackSettings } from './engine';
import { musicLibrary } from './library';
import {
  buildPalette,
  chooseTrack,
  type Palette,
  type Played,
} from './matcher';
import { musicTransition } from './transitions';
import type { Demand } from './demand';
import { ostAlbum } from './ostAlbum';
import {
  albumChapters,
  cueLabels,
  engineTrack,
  planTransition,
  sceneAt,
  skipCandidate,
  type MapChapter,
} from './ost';
interface CurrentScene {
  bookTitle?: string;
  /** Spine hrefs and paragraph counts; identity changes only when the book does. */
  spine?: { href: string; paragraphs: number }[];
  /** Paragraph index in the OST map's unit (leaf `<p>` blocks). */
  mapParagraph?: number;
  sceneIndex: number;
  navigation?: boolean;
  bookId: string;
  chapter: number;
  paragraph: number;
  chapterWords: number;
  scene: Scene;
  nextScene?: Scene;
  remainingWords?: number;
  wpm?: number;
  demand: Demand;
  palette?: Palette;
}
export class MusicController {
  private ducked = false;
  duck(enabled: boolean) {
    this.ducked = enabled;
    this.engine.configure({
      ...this.settings,
      master: this.settings.master * (enabled ? 0.2 : 1),
    });
  }
  private observation?: { chapter: number; index: number; paragraph: number };
  private sceneNumber = 0;
  constructor(private engine = new AudioEngine()) {
    this.engine.onBgmEnded = () => {
      if (this.snapshot.playing)
        void this.resetTrack().catch(() =>
          this.update({ status: 'Не удалось включить следующий трек.' }),
        );
    };
    this.engine.onAmbientEnded = () => {
      this.lastAmbientId = this.ambientId;
      this.ambientId = undefined;
      if (this.snapshot.playing)
        void this.tick().catch(() => this.reportUnavailable());
    };
  }
  private ticking = false;
  private current?: CurrentScene;
  private playedScene?: CurrentScene;
  private state?: SchedulerState;
  private epoch = 0;
  private ambientId?: string;
  private lastAmbientId?: string;
  private ambientCandidate?: string;
  private ambientSince = 0;
  private listeners = new Set<() => void>();
  settings: PlaybackSettings = playbackDefaults;
  scheduler: SchedulerParams = defaults;
  /** OST map state: chapters of the open book, the scene in effect and the track playing. */
  private album?: {
    bookId: string;
    spine?: CurrentScene['spine'];
    version: number;
    chapters?: Map<number, MapChapter>;
  };
  private albumVersion = 0;
  private albumTrack?: string;
  private albumScene?: string;
  private albumPending?: { key: string; since: number };
  /** Recent map transitions, newest last; kept small for diagnostics and tests. */
  transitions: {
    at: number;
    scene: string;
    from?: string;
    to: string;
    seconds: number;
    stinger?: string;
  }[] = [];
  snapshot = {
    locked: false,
    playing: false,
    library: false,
    album: false,
    /** True when the album map covers the open book and drives the music. */
    mapped: false,
    cue: '',
    scene: '',
    track: '',
    attribution: '',
    ambient: 'none',
    status: 'Подключите папку музыкальной библиотеки.',
  };
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getSnapshot = () => this.snapshot;
  toggleLock() {
    this.update({ locked: !this.snapshot.locked });
  }
  private update(value: Partial<typeof this.snapshot>) {
    this.snapshot = { ...this.snapshot, ...value };
    for (const fn of this.listeners) fn();
  }
  async restore() {
    try {
      this.settings = await repository.setting('playback', playbackDefaults);
      await this.restoreAlbum();
      if (await musicLibrary.restore())
        this.update({
          library: true,
          status: `Библиотека: ${musicLibrary.tracks.length} треков.`,
        });
    } catch {
      this.update({ status: 'Выберите папку библиотеки заново.' });
    }
  }
  async restoreAlbum() {
    try {
      const loaded = await ostAlbum.restore();
      this.albumVersion++;
      this.albumTrack = undefined;
      this.albumScene = undefined;
      this.update({
        album: loaded,
        ...(loaded && !this.snapshot.library
          ? { status: 'Альбом загружен: музыка идёт по карте сцен.' }
          : {}),
      });
      if (this.current) this.resolveAlbum(this.current);
      return loaded;
    } catch {
      this.update({ album: false, status: 'Не удалось открыть альбом.' });
      return false;
    }
  }
  async clearAlbum() {
    await this.pause();
    this.epoch++;
    this.engine.clearLibrary();
    await ostAlbum.clear();
    this.albumVersion++;
    this.albumTrack = undefined;
    this.albumScene = undefined;
    this.update({
      album: false,
      mapped: false,
      cue: '',
      scene: '',
      track: '',
      status: 'Альбом удалён с устройства.',
    });
  }
  async clear() {
    await this.pause();
    this.epoch++;
    this.engine.clearLibrary();
    musicLibrary.destroy();
    await repository.setSetting('musicRoot', undefined);
    await repository.setSetting('musicImported', false);
    await cleanupMusicImports();
    this.playedScene = undefined;
    this.ambientId = undefined;
    this.update({
      playing: false,
      library: false,
      track: '',
      ambient: 'none',
      status: 'Музыкальная библиотека очищена.',
    });
  }
  async connect(reconnect = false) {
    try {
      if (reconnect) {
        if (!(await musicLibrary.restore(true))) throw new Error();
      } else await musicLibrary.pick();
      this.epoch++;
      this.engine.clearLibrary();
      this.playedScene = undefined;
      this.ambientId = undefined;
      this.update({
        playing: false,
        track: '',
        library: true,
        status: `Библиотека: ${musicLibrary.tracks.length} треков.`,
      });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return false;
      this.update({
        status:
          'Не удалось открыть библиотеку. Проверьте доступ и файлы library.json / ambient.json.',
      });
      return false;
    }
  }
  async start() {
    try {
      await this.engine.resume();
      this.duck(this.ducked);
      this.update({ playing: true, status: 'Звук включён.' });
      if ('mediaSession' in navigator) {
        navigator.mediaSession.setActionHandler(
          'play',
          () => void this.start(),
        );
        navigator.mediaSession.setActionHandler(
          'pause',
          () => void this.pause(),
        );
        navigator.mediaSession.playbackState = 'playing';
      }
      await this.tick();
    } catch {
      await this.engine.pause();
      this.update({
        playing: false,
        status:
          'Не удалось воспроизвести файл. Проверьте формат аудио и доступ к папке.',
      });
    }
  }
  async pause() {
    await this.engine.pause();
    this.update({ playing: false });
    if ('mediaSession' in navigator)
      navigator.mediaSession.playbackState = 'paused';
  }
  reportUnavailable() {
    this.update({
      status: 'Аудиофайл недоступен. Проверьте доступ к папке и формат файла.',
    });
  }
  configure(settings: PlaybackSettings, scheduler: SchedulerParams) {
    this.settings = settings;
    this.scheduler = scheduler;
    this.duck(this.ducked);
  }
  setScene(current: CurrentScene) {
    if (this.current?.bookId !== current.bookId) {
      this.epoch++;
      this.engine.stop();
      this.playedScene = undefined;
      this.state = undefined;
      this.ambientId = undefined;
      this.albumTrack = undefined;
      this.albumScene = undefined;
      this.update({ track: '' });
    }
    this.current = current;
    this.resolveAlbum(current);
    if (this.snapshot.playing)
      void this.tick().catch(() =>
        this.update({ status: 'Аудиофайл недоступен. Проверьте библиотеку.' }),
      );
  }
  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.runTick();
    } finally {
      this.ticking = false;
    }
  }
  /** Find the open book's map chapters and show the scene in effect, playing or not. */
  private resolveAlbum(current: CurrentScene) {
    if (
      this.album?.bookId !== current.bookId ||
      this.album.spine !== current.spine ||
      this.album.version !== this.albumVersion
    )
      this.album = {
        bookId: current.bookId,
        spine: current.spine,
        version: this.albumVersion,
        chapters:
          ostAlbum.map && current.spine
            ? albumChapters(
                ostAlbum.map,
                { title: current.bookTitle ?? '' },
                current.spine,
              )
            : undefined,
      };
    const chapter = this.album.chapters?.get(current.chapter);
    const index = chapter
      ? sceneAt(chapter, current.mapParagraph ?? current.paragraph)
      : -1;
    const scene = chapter?.scenes[index];
    const next = {
      mapped: !!this.album.chapters,
      cue: scene ? (cueLabels[scene.cue] ?? scene.cue) : '',
      scene: scene
        ? `Глава ${chapter!.ch} · сцена ${index + 1} из ${chapter!.scenes.length}`
        : '',
    };
    if (
      next.mapped !== this.snapshot.mapped ||
      next.cue !== this.snapshot.cue ||
      next.scene !== this.snapshot.scene
    )
      this.update(next);
    return scene && chapter ? { chapter, index, scene } : undefined;
  }
  /** Map mode: returns false when the matcher should handle this position. */
  private async runAlbumTick(current: CurrentScene, epoch: number) {
    if (!this.album?.chapters) return false;
    const chapters = this.album.chapters;
    const found = this.resolveAlbum(current);
    if (!found) return !!this.albumTrack; // unmapped section: keep current music
    const { chapter, index, scene } = found;
    const key = `${current.chapter}:${index}`;
    const first = !this.albumTrack;
    if (key === this.albumScene && !first) {
      this.albumPending = undefined;
      return true;
    }
    if (this.snapshot.locked && !first) return true;
    // Page flipping through several scenes should not churn crossfades.
    const now = performance.now();
    if (this.albumPending?.key !== key) this.albumPending = { key, since: now };
    if (!first && !current.navigation && now - this.albumPending.since < 1200)
      return true;
    const plan = planTransition(this.albumTrack, scene, ostAlbum.byId, {
      jumped: current.navigation,
      first,
    });
    if (plan.kind === 'fallback') return false;
    this.albumScene = key;
    this.albumPending = undefined;
    if (plan.kind === 'keep') {
      if (plan.reason === 'missing-track')
        this.update({
          status: `Трек «${scene.track}» ещё не готов — играет прежний.`,
        });
    } else {
      if (plan.stinger) {
        const length = await this.engine.stinger(
          engineTrack(plan.stinger),
          ostAlbum,
        );
        if (epoch !== this.epoch) return true;
        await new Promise((r) => setTimeout(r, Math.min(900, length * 500)));
        if (epoch !== this.epoch) return true;
      }
      await this.engine.transition(
        'bgm',
        engineTrack(plan.track),
        ostAlbum,
        plan.seconds,
      );
      if (epoch !== this.epoch) return true;
      const record = {
        at: Date.now(),
        scene: `${chapter.ch}:${scene.p}-${scene.p_end}`,
        from: this.albumTrack,
        to: plan.track.id,
        seconds: plan.seconds,
        stinger: plan.stinger?.id,
      };
      this.transitions = [...this.transitions, record].slice(-20);
      console.info('[ost] transition', JSON.stringify(record));
      this.albumTrack = plan.track.id;
      this.update({
        track: plan.track.title,
        attribution: 'Альбом книги',
        status: 'Музыка идёт по карте сцен альбома.',
      });
      if ('mediaSession' in navigator)
        navigator.mediaSession.metadata = new MediaMetadata({
          title: plan.track.title,
          album: ostAlbum.map?.book ?? 'OST',
        });
    }
    // Preload only the next scene's track: the rest of the album stays on disk.
    const following =
      chapter.scenes[index + 1] ?? chapters.get(current.chapter + 1)?.scenes[0];
    const upcoming = following && ostAlbum.byId.get(following.track);
    if (upcoming && upcoming.id !== this.albumTrack)
      void this.engine.prepare(engineTrack(upcoming), ostAlbum).catch(() => {});
    return true;
  }
  /** Reader "next track": another loop with the scene's cue, until the scene changes. */
  async skipTrack() {
    if (!this.album?.chapters || !this.current || !this.albumTrack)
      return this.resetTrack();
    const found = this.resolveAlbum(this.current);
    const next = skipCandidate(
      ostAlbum.tracks,
      found?.scene.cue ?? '',
      this.albumTrack,
    );
    if (!next || next.id === this.albumTrack) return;
    const epoch = this.epoch;
    await this.engine.transition('bgm', engineTrack(next), ostAlbum, 1.5);
    if (epoch !== this.epoch) return;
    this.albumTrack = next.id;
    this.update({ track: next.title });
  }
  private async runTick() {
    const current = this.current;
    if (
      !current ||
      !this.snapshot.playing ||
      (!this.snapshot.library && !this.snapshot.album)
    )
      return;
    const epoch = this.epoch;
    if (await this.runAlbumTick(current, epoch)) return;
    if (epoch !== this.epoch) return;
    if (!this.snapshot.library) {
      this.update({
        status: this.album?.chapters
          ? 'Для этой сцены нет трека в альбоме.'
          : 'Альбом составлен для другой книги.',
      });
      return;
    }
    let palette = current.palette;
    if (!palette) {
      // Keep the library available until the reader explicitly saves a palette.
      palette = {
        bookId: current.bookId,
        trackIds: musicLibrary.tracks.map((t) => t.id),
        pinned: [],
        banned: [],
        leitmotifs: {},
        createdAt: 0,
      };
    }
    if (epoch !== this.epoch) return;
    const observed = this.observation;
    this.sceneNumber += observed
      ? observed.chapter === current.chapter
        ? current.sceneIndex - observed.index
        : 1
      : 0;
    const jumped =
      current.navigation &&
      (!observed ||
        observed.chapter !== current.chapter ||
        observed.paragraph !== current.paragraph);
    this.observation = {
      chapter: current.chapter,
      index: current.sceneIndex,
      paragraph: current.paragraph,
    };
    const change = musicTransition(
      this.playedScene?.scene,
      current.scene,
      this.playedScene?.chapter !== current.chapter,
      current.chapterWords,
      this.state,
      current.paragraph,
      performance.now() / 1000,
      this.settings,
      this.scheduler,
      { jumped, sceneIndex: this.sceneNumber },
    );
    this.state = change.state;
    if (change.switch && (!this.snapshot.locked || !this.playedScene)) {
      const history = await repository.setting<Played[]>(
        `played:${current.bookId}`,
        [],
      );
      const selected = chooseTrack(
        current.scene,
        musicLibrary.tracks,
        palette,
        history,
        current.chapter,
        this.settings.noRepeatChapters,
      );
      if (epoch !== this.epoch) return;
      await this.engine.transition(
        'bgm',
        selected,
        musicLibrary,
        change.seconds,
      );
      if (epoch !== this.epoch) return;
      if (selected) {
        await repository.setSetting(
          `played:${current.bookId}`,
          [
            ...history,
            { trackId: selected.id, chapter: current.chapter, at: Date.now() },
          ].slice(-1000),
        );
        this.update({
          track: selected.title,
          attribution:
            selected.attribution ?? `${selected.artist} · ${selected.license}`,
          status: 'Играет палитра книги.',
        });
        if ('mediaSession' in navigator)
          navigator.mediaSession.metadata = new MediaMetadata({
            title: selected.title,
            artist: selected.artist,
            album: selected.album,
          });
      } else
        this.update({
          track: '',
          attribution: '',
          status:
            'Нет подходящего нового трека с учётом запретов и недавних глав.',
        });
      this.playedScene = current;
    }
    if (
      current.nextScene &&
      !this.state?.skimming &&
      lookAhead(
        current.remainingWords ?? Infinity,
        current.wpm ?? 250,
        this.scheduler,
      ).prepare
    ) {
      const history = await repository.setting<Played[]>(
        `played:${current.bookId}`,
        [],
      );
      const next = chooseTrack(
        current.nextScene,
        musicLibrary.tracks,
        palette,
        history,
        current.chapter,
        this.settings.noRepeatChapters,
        () => 0,
      );
      void this.engine.prepare(next, musicLibrary).catch(() => {});
    }
    const ambientOptions = musicLibrary.ambient.filter(
      (a) => a.ambient === current.scene.ambient && a.ambient !== 'none',
    );
    const nextAmbient = ambientOptions.filter(
      (a) => a.id !== this.lastAmbientId,
    );
    const candidates = nextAmbient.length ? nextAmbient : ambientOptions;
    const ambient =
      ambientOptions.find((a) => a.id === this.ambientId) ??
      candidates[Math.floor(Math.random() * candidates.length)];
    if (this.ambientCandidate !== current.scene.ambient) {
      this.ambientCandidate = current.scene.ambient;
      this.ambientSince = performance.now();
    }
    if (
      !this.state?.skimming &&
      (!this.ambientId || performance.now() - this.ambientSince >= 2000) &&
      ambient?.id !== this.ambientId
    ) {
      await this.engine.transition(
        'ambient',
        ambient,
        musicLibrary,
        this.settings.ambientFade,
      );
      if (epoch !== this.epoch) return;
      this.ambientId = ambient?.id;
      this.update({ ambient: ambient?.ambient ?? 'none' });
    }
  }
  async rebuild(demand: Demand) {
    const old = await repository.setting<Palette | undefined>(
      `palette:${demand.bookId}`,
      undefined,
    );
    const next = buildPalette(demand, musicLibrary.tracks);
    if (old) {
      next.pinned = old.pinned;
      next.banned = old.banned;
      next.leitmotifs = old.leitmotifs;
    }
    await repository.setSetting(`palette:${demand.bookId}`, next);
    this.update({
      status: `Палитра сохранена: ${next.trackIds.length} треков.`,
    });
  }
  async resetTrack() {
    this.playedScene = undefined;
    this.update({ track: '' });
    await this.tick();
  }
}
export const music = new MusicController();
