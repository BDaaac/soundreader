import { z } from 'zod';
import type { AmbientTrack, LibraryTrack } from './contract';
import type { LocalLibraryAudioSource } from './library';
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
type Voice = { source: AudioBufferSourceNode; gain: GainNode };
type Bus = 'bgm' | 'ambient';
export class AudioEngine {
  onBgmEnded?: () => void;
  private context?: AudioContext;
  private master?: GainNode;
  private buses?: Record<Bus, GainNode>;
  private current: Partial<Record<Bus, Voice>> = {};
  private all = new Set<Voice>();
  private epochs: Record<Bus, number> = { bgm: 0, ambient: 0 };
  private buffers = new Map<string, AudioBuffer>();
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
  }
  async pause() {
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
    library: LocalLibraryAudioSource,
    seconds: number,
  ) {
    const epoch = ++this.epochs[bus];
    if (!this.context || !this.buses) throw new Error('Сначала включите звук.');
    let incoming: Voice | undefined;
    if (track) {
      let buffer = this.buffers.get(track.path);
      if (!buffer) {
        buffer = await this.context.decodeAudioData(
          await (await library.read(track.path)).arrayBuffer(),
        );
        if (epoch !== this.epochs[bus]) return;
        this.buffers.set(track.path, buffer);
        while (this.buffers.size > 4)
          this.buffers.delete(this.buffers.keys().next().value!);
      }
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
    const now = this.context.currentTime;
    const old = this.current[bus];
    const count = 128;
    const fadeIn = new Float32Array(count),
      fadeOut = new Float32Array(count);
    const normalization = track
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
    this.buffers.clear();
  }
  async destroy() {
    this.stop();
    await this.context?.close();
    this.context = undefined;
    this.buffers.clear();
  }
}
