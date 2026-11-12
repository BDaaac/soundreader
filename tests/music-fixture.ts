import { zipSync, strToU8 } from 'fflate';
export function mobileMusicFixture() {
  const rate = 8000;
  const buffer = Buffer.alloc(44 + rate * 4);
  buffer.write('RIFF');
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(rate * 4, 40);
  for (let i = 0; i < rate * 2; i++)
    buffer.writeInt16LE(
      Math.round(Math.sin((i / rate) * Math.PI * 440) * 500),
      44 + i * 2,
    );
  const tracks = Array.from({ length: 2 }, (_, i) => ({
    id: `test${i}`,
    path: `bgm/test${i}.wav`,
    title: `Тихий берег ${i + 1}`,
    album: 'Тестовая музыка',
    artist: 'Генератор теста',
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
    loop: [0, 2],
    intro_skip: 0,
    rating: 1,
    reviewed: true,
    tag_confidence: 1,
    tag_sources: ['features'],
  }));
  const entries = {
    'library.json': strToU8(JSON.stringify(tracks)),
    'ambient.json': strToU8('[]'),
    'bgm/test0.wav': buffer,
    'bgm/test1.wav': buffer,
  };
  return { zip: Buffer.from(zipSync(entries)), entries };
}
