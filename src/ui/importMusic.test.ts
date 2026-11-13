import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { musicFiles, validateMusicFiles, streamMusicZip } from './importMusic';
const track = {
  id: 'one',
  path: 'bgm/one.wav',
  title: 'Тест',
  album: '',
  artist: '',
  source: 'user-supplied',
  license: 'cc0',
  attribution: null,
  cue: 'slice_of_life',
  intensity: 1,
  setting: 'neutral',
  bpm: 60,
  vocals: false,
  mode: 'major',
  loudness_lufs: -21,
  duration: 2,
  loop: null,
  intro_skip: 0,
  rating: 1,
  reviewed: true,
  tag_confidence: 1,
  tag_sources: ['features'],
};
async function zipFiles(file: File) {
  const entries = new Map<string, Blob>();
  await streamMusicZip(file, async (path) => {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    return {
      write: async (data) => {
        chunks.push(data);
      },
      close: async () => {
        entries.set(path, new Blob(chunks));
      },
      abort: async () => {},
    };
  });
  return entries;
}
const files = () =>
  new Map<string, Blob>([
    ['library.json', new Blob([JSON.stringify([track])])],
    ['ambient.json', new Blob(['[]'])],
    ['one.wav', new Blob(['fixture'])],
  ]);
describe('mobile library validation', () => {
  it('requires ZIP when different paths have the same mobile basename', async () => {
    const entries = files();
    entries.set(
      'library.json',
      new Blob([
        JSON.stringify([track, { ...track, id: 'two', path: 'other/one.wav' }]),
      ]),
    );
    await expect(validateMusicFiles(entries)).rejects.toThrow(
      'сохранением структуры',
    );
  });
  it('maps a mobile basename to the manifest path', async () => {
    expect((await validateMusicFiles(files())).has('bgm/one.wav')).toBe(true);
  });
  it('rejects missing audio before any storage writes', async () => {
    const entries = files();
    entries.delete('one.wav');
    await expect(validateMusicFiles(entries)).rejects.toThrow('Не найден');
  });
  it('rejects invalid taxonomy and traversal in manifests', async () => {
    for (const invalid of [
      { ...track, cue: 'invented' },
      { ...track, path: '../one.wav' },
    ]) {
      const entries = files();
      entries.set('library.json', new Blob([JSON.stringify([invalid])]));
      await expect(validateMusicFiles(entries)).rejects.toThrow('формату');
    }
  });
  it('reads a nested ZIP library', async () => {
    const data = zipSync({
      'pack/library.json': strToU8(JSON.stringify([track])),
      'pack/ambient.json': strToU8('[]'),
      'pack/bgm/one.wav': strToU8('fixture'),
    });
    const entries = await zipFiles(new File([data], 'library.zip'));
    expect((await validateMusicFiles(entries)).size).toBe(3);
  });
  it('rejects traversal archive entries', async () => {
    const data = zipSync({ '../bad': strToU8('bad') });
    await expect(zipFiles(new File([data], 'bad.zip'))).rejects.toThrow(
      'недопустимые',
    );
  });
  it('rejects duplicate mobile file names', async () => {
    await expect(
      musicFiles([new File(['a'], 'same.wav'), new File(['b'], 'same.wav')]),
    ).rejects.toThrow('одинаковые');
  });
});

it('normalizes dot prefixes and bounds streamed output with write backpressure', async () => {
  const data = zipSync({
    './audio.wav': new Uint8Array(4 * 1024 * 1024).fill(123),
  });
  let total = 0,
    pending = 0,
    maxPending = 0;
  await streamMusicZip(new File([data], 'big.zip'), async (path) => {
    expect(path).toBe('audio.wav');
    return {
      write: async (chunk) => {
        pending++;
        maxPending = Math.max(maxPending, pending);
        await new Promise((resolve) => setTimeout(resolve, 1));
        total += chunk.length;
        pending--;
      },
      close: async () => {},
      abort: async () => {},
    };
  });
  expect(total).toBe(4 * 1024 * 1024);
  expect(maxPending).toBe(1);
});
it('rejects corrupt streams and normalised duplicate paths', async () => {
  await expect(zipFiles(new File(['not zip'], 'bad.zip'))).rejects.toThrow();
  const data = zipSync({ './a': strToU8('a'), a: strToU8('b') });
  await expect(zipFiles(new File([data], 'duplicate.zip'))).rejects.toThrow(
    'одинаковые',
  );
});
it('propagates storage failures and aborts unfinished writes', async () => {
  const data = zipSync({ a: new Uint8Array(100) });
  let aborted = false;
  await expect(
    streamMusicZip(new File([data], 'test.zip'), async () => ({
      write: async () => {
        throw new Error('quota');
      },
      close: async () => {},
      abort: async () => {
        aborted = true;
      },
    })),
  ).rejects.toThrow('quota');
  expect(aborted).toBe(true);
});

it('accepts Windows archives that store backslash separators but still rejects traversal', async () => {
  const ok = zipSync({ 'tracks\\a.ogg': strToU8('a') });
  expect([...(await zipFiles(new File([ok], 'win.zip'))).keys()]).toEqual([
    'tracks/a.ogg',
  ]);
  const bad = zipSync({ '..\\evil': strToU8('x') });
  await expect(zipFiles(new File([bad], 'bad.zip'))).rejects.toThrow(
    'недопустимые',
  );
});

it('reports compressed-input progress up to the archive size', async () => {
  const data = zipSync({ a: new Uint8Array(600 * 1024).fill(7) });
  const seen: number[] = [];
  await streamMusicZip(
    new File([data], 'p.zip'),
    async () => ({
      write: async () => {},
      close: async () => {},
      abort: async () => {},
    }),
    (done, total) => {
      expect(total).toBe(data.length);
      seen.push(done);
    },
  );
  expect(seen.at(-1)).toBe(data.length);
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
});
