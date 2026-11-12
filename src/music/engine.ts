import { z } from 'zod';
import type { AmbientTrack, LibraryTrack } from './contract';
/** Anything that can read an audio file by library-relative path. */
export interface AudioFiles {
  read(path: string): Promise<Blob>;
}
export const playbackSchema = z.object({
  master: z.number().min(0).max(1).default(0.6),
  bgm: z.number().min(0).max(1).default(0.8),
  ambient: z.number().min(0).max(1).default(1),
  ambientDb: z.number().min(-60).max(0).default(-9),
  muteBgm: z.boolean().default(false),
  muteAmbient: z.boolean().default(false),
  noRepeatChapters: z.number().int().min(0).max(50).default(7),
  ambientFade: z.number().min(0.5).max(30).default(6),
  calmFade: z.number().min(0.5).max(15).default(4),
  urgentFade: z.number().min(0.1).max(5).default(1.5),
  longChapterWords: z.number().int().min(500).max(50000).default(5000),
});
export type PlaybackSettings = z.infer<typeof playbackSchema>;
export const playbackDefaults = playbackSchema.parse({});
export const relativeGain = (db: number) => 10 ** (db / 20);
type Voice = {
  source: { stop(when?: number): void; disconnect(): void };
  gain: GainNode;
  media?: HTMLAudioElement;
};
type Bus = 'bgm' | 'ambient';
export class AudioEngine {
  onBgmEnded?: () => void;
  onAmbientEnded?: () => void;
  private context?: AudioContext;
  private master?: GainNode;
  private buses?: Record<Bus, GainNode>;
  private current: Partial<Record<Bus, Voice>> = {};
  private all = new Set<Voice>();
  private epochs: Record<Bus, number> = { bgm: 0, ambient: 0 };
  private buffers = new Map<string, AudioBuffer>();
  private pending = new Map<string, Promise<AudioBuffer>>();
  private generation = 0;
  readonly maxBufferBytes = 64 * 1024 * 1024;
  get bufferedBytes() {
    return [...this.buffers.values()].reduce(
      (n, b) => n + b.length * b.numberOfChannels * 4,
      0,
    );
  }
  private async buffer(path: string, library: AudioFiles) {
    const cached = this.buffers.get(path);
    if (cached) return cached;
    const existing = this.pending.get(path);
    if (existing) return existing;
    const generation = this.generation;
    const promise = (async () => {
      const buffer = await this.context!.decodeAudioData(
        await (await library.read(path)).arrayBuffer(),
      );
      const bytes = buffer.length * buffer.numberOfChannels * 4;
      if (generation === this.generation && bytes <= this.maxBufferBytes) {
        while (
          this.bufferedBytes + bytes > this.maxBufferBytes &&
          this.buffers.size
        )
          this.buffers.delete(this.buffers.keys().next().value!);
        this.buffers.set(path, buffer);
      }
      return buffer;
    })();
    this.pending.set(path, promise);
    try {
      return await promise;
    } finally {
      if (this.pending.get(path) === promise) this.pending.delete(path);
    }
  }
  async prepare(track: LibraryTrack | undefined, library: AudioFiles) {
    if (track && track.duration <= 180 && this.context)
      await this.buffer(track.path, library);
  }
  async resume() {
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
      this.buses = {
        bgm: this.context.createGain(),
        ambient: this.context.createGain(),
      };
      this.buses.bgm.connect(this.master);
      this.buses.ambient.connect(this.master);
    }
    await this.context.resume();
    await Promise.all([...this.all].map((v) => v.media?.play()));
  }
  async pause() {
    for (const voice of this.all) voice.media?.pause();
    await this.context?.suspend();
  }
  configure(p: PlaybackSettings) {
    if (!this.context || !this.master || !this.buses) return;
    const time = this.context.currentTime;
    this.master.gain.setTargetAtTime(p.master, time, 0.03);
    this.buses.bgm.gain.setTargetAtTime(p.muteBgm ? 0 : p.bgm, time, 0.03);
    this.buses.ambient.gain.setTargetAtTime(
      p.muteAmbient ? 0 : p.ambient * relativeGain(p.ambientDb),
      time,
      0.03,
    );
  }
  async transition(
    bus: Bus,
    track: LibraryTrack | AmbientTrack | undefined,
    library: AudioFiles,
    seconds: number,
  ) {
    const epoch = ++this.epochs[bus];
    if (!this.context || !this.buses) throw new Error('Сначала включите звук.');
    let incoming: Voice | undefined;
    if (track) {
      if (bus === 'ambient' || track.duration > 180) {
        const file = await library.read(track.path);
        if (epoch !== this.epochs[bus]) return;
        const url = URL.createObjectURL(file);
        const media = new Audio(url);
        media.preload = 'auto';
        const node = this.context.createMediaElementSource(media);
        const gain = this.context.createGain();
        gain.gain.value = 0;
        node.connect(gain);
        gain.connect(this.buses[bus]);
        let timer: ReturnType<typeof setTimeout> | undefined;
        let disposed = false;
        const cleanup = () => {
          if (disposed) return;
          disposed = true;
          clearTimeout(timer);
          media.pause();
          media.removeAttribute('src');
          media.load();
          node.disconnect();
          gain.disconnect();
          URL.revokeObjectURL(url);
          this.all.delete(voice);
        };
        const voice: Voice = {
          media,
          gain,
          source: {
            stop: (when = this.context!.currentTime) => {
              clearTimeout(timer);
              const delay =
                Math.max(0, when - this.context!.currentTime) * 1000;
              if (delay) timer = setTimeout(cleanup, delay);
              else cleanup();
            },
            disconnect: cleanup,
          },
        };
        media.currentTime = 'intro_skip' in track ? track.intro_skip : 0;
        if (track.loop) {
          const [start, end] = track.loop;
          media.ontimeupdate = () => {
            if (media.currentTime >= end) media.currentTime = start;
          };
          media.onended = () => {
            media.currentTime = start;
            void media.play().catch(() => cleanup());
          };
        } else
          media.onended = () => {
            cleanup();
            if (this.current[bus] === voice) {
              delete this.current[bus];
              (bus === 'bgm' ? this.onBgmEnded : this.onAmbientEnded)?.();
            }
          };
        this.all.add(voice);
        try {
          await media.play();
        } catch (error) {
          cleanup();
          throw error;
        }
        if (epoch !== this.epochs[bus]) {
          cleanup();
          return;
        }
        incoming = voice;
      } else {
        const buffer = await this.buffer(track.path, library);
        if (epoch !== this.epochs[bus]) return;
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        const gain = this.context.createGain();
        source.connect(gain);
        gain.connect(this.buses[bus]);
        source.loop = !!track.loop;
        if (track.loop) {
          source.loopStart = Math.min(track.loop[0], buffer.duration);
          source.loopEnd = Math.min(track.loop[1], buffer.duration);
          if (source.loopEnd <= source.loopStart)
            throw new Error('Точки повтора выходят за длину аудио.');
        }
        gain.gain.value = 0;
        source.start(
          0,
          Math.min(
            'intro_skip' in track ? track.intro_skip : 0,
            Math.max(0, buffer.duration - 0.01),
          ),
        );
        incoming = { source, gain };
        this.all.add(incoming);
        source.onended = () => {
          source.disconnect();
          gain.disconnect();
          this.all.delete(incoming!);
          if (bus === 'bgm' && this.current[bus] === incoming && !source.loop) {
            delete this.current[bus];
            this.onBgmEnded?.();
          }
        };
      }
    }
    const now = this.context.currentTime;
    const old = this.current[bus];
    const count = 128;
    const fadeIn = new Float32Array(count),
      fadeOut = new Float32Array(count);
    const normalization =
      track && bus === 'bgm'
        ? Math.min(2, relativeGain(-21 - track.loudness_lufs))
        : 1;
    const oldLevel = old?.gain.gain.value ?? 0;
    for (let i = 0; i < count; i++) {
      fadeIn[i] = Math.sin(((i / (count - 1)) * Math.PI) / 2) * normalization;
      fadeOut[i] = Math.cos(((i / (count - 1)) * Math.PI) / 2) * oldLevel;
    }
    if (old) {
      old.gain.gain.cancelAndHoldAtTime(now);
      old.gain.gain.setValueCurveAtTime(fadeOut, now, seconds);
      old.source.stop(now + seconds + 0.03);
    }
    incoming?.gain.gain.setValueCurveAtTime(fadeIn, now, seconds);
    this.current[bus] = incoming;
  }
  /** Play a short non-looping cue once over the music bus, dipping the current track. */
  async stinger(track: LibraryTrack, library: AudioFiles, dip = 0.3) {
    if (!this.context || !this.buses) return 0;
    const buffer = await this.buffer(track.path, library);
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.buses.bgm);
    const voice: Voice = { source, gain: this.context.createGain() };
    this.all.add(voice);
    source.onended = () => {
      source.disconnect();
      this.all.delete(voice);
    };
    source.start(now);
    const current = this.current.bgm?.gain.gain;
    if (current) {
      current.cancelAndHoldAtTime(now);
      current.setTargetAtTime(current.value * dip, now, 0.08);
    }
    return buffer.duration;
  }
  stop() {
    this.epochs.bgm++;
    this.epochs.ambient++;
    for (const voice of this.all) {
      try {
        voice.source.stop();
      } catch {
        /* already stopped */
      }
      voice.source.disconnect();
      voice.gain.disconnect();
    }
    this.all.clear();
    this.current = {};
  }
  clearLibrary() {
    this.stop();
    this.generation++;
    this.pending.clear();
    this.buffers.clear();
  }
  async destroy() {
    this.stop();
    await this.context?.close();
    this.context = undefined;
    this.generation++;
    this.pending.clear();
    this.buffers.clear();
  }
}
