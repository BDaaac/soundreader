import type { Scene } from '../analysis/schema';
import { repository } from '../storage/repository';
import {
  defaults,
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
interface CurrentScene {
  sceneIndex: number;
  navigation?: boolean;
  bookId: string;
  chapter: number;
  paragraph: number;
  chapterWords: number;
  scene: Scene;
  demand: Demand;
}
export class MusicController {
  private observation?: { chapter: number; index: number; paragraph: number };
  private sceneNumber = 0;
  constructor() {
    this.engine.onBgmEnded = () => {
      if (this.snapshot.playing)
        void this.resetTrack().catch(() =>
          this.update({ status: 'Не удалось включить следующий трек.' }),
        );
    };
  }
  private engine = new AudioEngine();
  private current?: CurrentScene;
  private playedScene?: CurrentScene;
  private state?: SchedulerState;
  private epoch = 0;
  private ambientId?: string;
  private listeners = new Set<() => void>();
  settings: PlaybackSettings = playbackDefaults;
  scheduler: SchedulerParams = defaults;
  snapshot = {
    playing: false,
    library: false,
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
  private update(value: Partial<typeof this.snapshot>) {
    this.snapshot = { ...this.snapshot, ...value };
    for (const fn of this.listeners) fn();
  }
  async restore() {
    try {
      this.settings = await repository.setting('playback', playbackDefaults);
      if (await musicLibrary.restore())
        this.update({
          library: true,
          status: `Библиотека: ${musicLibrary.tracks.length} треков.`,
        });
    } catch {
      this.update({ status: 'Выберите папку библиотеки заново.' });
    }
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
    } catch {
      this.update({
        status:
          'Не удалось открыть библиотеку. Проверьте доступ и файлы library.json / ambient.json.',
      });
    }
  }
  async start() {
    try {
      await this.engine.resume();
      this.engine.configure(this.settings);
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
    this.engine.configure(settings);
  }
  setScene(current: CurrentScene) {
    if (this.current?.bookId !== current.bookId) {
      this.epoch++;
      this.engine.stop();
      this.playedScene = undefined;
      this.state = undefined;
      this.ambientId = undefined;
      this.update({ track: '' });
    }
    this.current = current;
    if (this.snapshot.playing)
      void this.tick().catch(() =>
        this.update({ status: 'Аудиофайл недоступен. Проверьте библиотеку.' }),
      );
  }
  async tick() {
    const current = this.current;
    if (!current || !this.snapshot.playing || !this.snapshot.library) return;
    const epoch = ++this.epoch;
    let palette = await repository.setting<Palette | undefined>(
      `palette:${current.bookId}`,
      undefined,
    );
    if (!palette) {
      if (!current.demand.scenes) {
        this.update({ status: 'Сначала проанализируйте хотя бы одну главу.' });
        return;
      }
      palette = buildPalette(current.demand, musicLibrary.tracks);
      await repository.setSetting(`palette:${current.bookId}`, palette);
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
    if (change.switch) {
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
    const ambient = musicLibrary.ambient.find(
      (a) => a.ambient === current.scene.ambient && a.ambient !== 'none',
    );
    if (ambient?.id !== this.ambientId) {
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
