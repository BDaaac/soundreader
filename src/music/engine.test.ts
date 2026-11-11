import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine, playbackDefaults, relativeGain } from './engine';
import type { LibraryTrack, AmbientTrack } from './contract';
import type { LocalLibraryAudioSource } from './library';
afterEach(() => vi.unstubAllGlobals());
function setup() {
  const gain = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: {
      value: 0,
      setTargetAtTime: vi.fn(),
      cancelAndHoldAtTime: vi.fn(),
      setValueCurveAtTime: vi.fn(),
    },
  });
  const decode = vi.fn(async () => ({
    length: 8 * 1024 * 1024,
    numberOfChannels: 1,
    duration: 120,
  }));
  const context = {
    currentTime: 0,
    destination: {},
    resume: vi.fn(),
    suspend: vi.fn(),
    close: vi.fn(),
    createGain: vi.fn(gain),
    decodeAudioData: decode,
    createBufferSource: vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      loop: false,
      onended: undefined as (() => void) | undefined,
    })),
    createMediaElementSource: vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
  };
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor() {
        return context;
      }
    },
  );
  const medias: {
    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
    currentTime: number;
    onended?: () => void;
    ontimeupdate?: () => void;
  }[] = [];
  vi.stubGlobal(
    'Audio',
    class {
      currentTime = 0;
      play = vi.fn(async () => {});
      pause = vi.fn();
      load = vi.fn();
      removeAttribute = vi.fn();
      constructor() {
        medias.push(this);
      }
    },
  );
  const library = {
    read: vi.fn(async () => new Blob(['audio'])),
  } as unknown as LocalLibraryAudioSource;
  return { engine: new AudioEngine(), decode, context, library, medias };
}
test('M6: long BGM and all ambient tracks stream without whole-file PCM decoding; pause and cleanup work', async () => {
  const { engine, decode, context, library, medias } = setup();
  await engine.resume();
  await engine.transition(
    'bgm',
    {
      path: 'long',
      duration: 600,
      loudness_lufs: -21,
      intro_skip: 0,
      loop: null,
    } as LibraryTrack,
    library,
    1,
  );
  await engine.transition(
    'ambient',
    {
      path: 'ambient',
      duration: 10,
      loudness_lufs: -30,
      loop: [0, 10],
    } as AmbientTrack,
    library,
    1,
  );
  expect(decode).not.toHaveBeenCalled();
  expect(context.createMediaElementSource).toHaveBeenCalledTimes(2);
  await engine.pause();
  expect(medias.every((m) => m.pause.mock.calls.length > 0)).toBe(true);
  await engine.resume();
  expect(medias[0].play).toHaveBeenCalledTimes(2);
  engine.clearLibrary();
  expect(engine.bufferedBytes).toBe(0);
});
test('M6: preparation is reused and PCM cache is bounded by bytes', async () => {
  const { engine, decode, library } = setup();
  await engine.resume();
  const track = (path: string) =>
    ({
      path,
      duration: 120,
      loudness_lufs: -21,
      intro_skip: 0,
      loop: null,
    }) as LibraryTrack;
  await engine.prepare(track('a'), library);
  await engine.transition('bgm', track('a'), library, 1);
  expect(decode).toHaveBeenCalledTimes(1);
  for (const path of ['b', 'c', 'd'])
    await engine.prepare(track(path), library);
  expect(engine.bufferedBytes).toBeLessThanOrEqual(engine.maxBufferBytes);
  expect(engine.bufferedBytes).toBe(64 * 1024 * 1024);
  engine.clearLibrary();
  expect(engine.bufferedBytes).toBe(0);
});

test.each([120, 600])(
  'null-loop BGM plays once from intro_skip zero and signals the matcher (%s seconds)',
  async (duration) => {
    const { engine, context, library, medias } = setup();
    const ended = vi.fn();
    engine.onBgmEnded = ended;
    await engine.resume();
    await engine.transition(
      'bgm',
      {
        path: 'once',
        duration,
        intro_skip: 0,
        loop: null,
        loudness_lufs: -21,
      } as LibraryTrack,
      library,
      1,
    );
    if (duration > 180) {
      expect(medias[0].currentTime).toBe(0);
      expect(medias[0].ontimeupdate).toBeUndefined();
      medias[0].onended?.();
      expect(medias[0].play).toHaveBeenCalledTimes(1);
    } else {
      const source = context.createBufferSource.mock.results[0].value;
      expect(source.loop).toBe(false);
      expect(source.start).toHaveBeenCalledWith(0, 0);
      source.onended?.();
    }
    expect(ended).toHaveBeenCalledTimes(1);
  },
);

test('ambient retains exported loudness and applies only the user bus gain', async () => {
  const { engine, context, library, medias } = setup();
  const ended = vi.fn();
  engine.onAmbientEnded = ended;
  await engine.resume();
  engine.configure({ ...playbackDefaults, ambient: 0.5, ambientDb: -6 });
  await engine.transition(
    'ambient',
    {
      path: 'rain',
      duration: 600,
      loop: null,
      loudness_lufs: -30,
    } as AmbientTrack,
    library,
    1,
  );
  const gains = context.createGain.mock.results.map((r) => r.value);
  expect(gains[2].gain.setTargetAtTime).toHaveBeenLastCalledWith(
    0.5 * relativeGain(-6),
    0,
    0.03,
  );
  const curve = gains[3].gain.setValueCurveAtTime.mock
    .calls[0][0] as Float32Array;
  expect(curve[curve.length - 1]).toBe(1);
  medias[0].onended?.();
  expect(ended).toHaveBeenCalledTimes(1);
  expect(medias[0].play).toHaveBeenCalledTimes(1);
});
