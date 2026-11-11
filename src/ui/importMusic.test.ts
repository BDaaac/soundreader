import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { musicFiles, validateMusicFiles } from './importMusic';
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
    const entries = await musicFiles([new File([data], 'library.zip')]);
    expect((await validateMusicFiles(entries)).size).toBe(3);
  });
  it('rejects traversal archive entries', async () => {
    const data = zipSync({ '../bad': strToU8('bad') });
    await expect(musicFiles([new File([data], 'bad.zip')])).rejects.toThrow(
      'недопустимые',
    );
  });
  it('rejects duplicate mobile file names', async () => {
    await expect(
      musicFiles([new File(['a'], 'same.wav'), new File(['b'], 'same.wav')]),
    ).rejects.toThrow('одинаковые');
  });
});
