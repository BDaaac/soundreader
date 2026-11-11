import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine } from './engine';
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
    createGain: gain,
    decodeAudioData: decode,
    createBufferSource: () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }),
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
  }[] = [];
  vi.stubGlobal(
    'Audio',
    class {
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
