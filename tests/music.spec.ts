import { settingsSection } from './mobile-helpers';
import { openPanel } from './mobile-helpers';
import { test, expect } from '@playwright/test';
import { fixtureEpub } from './fixture';
import { neutralAnalysis } from '../src/analysis/schema';
import type { Chapter } from '../src/core/model';
function tone() {
  const rate = 8000,
    length = rate * 2,
    buffer = Buffer.alloc(44 + length * 2);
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
  buffer.writeUInt32LE(length * 2, 40);
  for (let i = 0; i < length; i++)
    buffer.writeInt16LE(
      Math.round(Math.sin((i / rate) * Math.PI * 2 * 220) * 1000),
      44 + i * 2,
    );
  return Array.from(buffer);
}
test('generated local library plays BGM and ambience, loops, exports demand and persists palette', async ({
  page,
}) => {
  await page.route('**/interactions', async (route) => {
    const request = route.request().postDataJSON() as { input: string };
    const input = JSON.parse(request.input) as {
      sections: { section: number; paragraphCount: number }[];
    };
    const sections = input.sections.map((item) => {
      const count = item.paragraphCount;
      const a = neutralAnalysis({
        hash: 'provider-does-not-echo-hash',
        paragraphs: Array(count).fill('fixture'),
        wordCount: count,
      } as Chapter);
      a.scenes[0].cue = 'mystery';
      a.scenes[0].ambient = 'rain';
      a.scenes[0].entities = [
        { kind: 'character', name: 'Тестовый герой', dominance: 0.8 },
      ];
      a.entities = [{ kind: 'character', name: 'Тестовый герой' }];
      return { section: item.section, analysis: a };
    });
    const response =
      sections.length === 1 ? sections[0].analysis : { sections };
    await route.fulfill({
      json: {
        id: 'mock',
        object: 'interaction',
        status: 'completed',
        model: 'gemini-3.8-flash',
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: JSON.stringify(response) }],
          },
        ],
      },
    });
  });
  await page.goto('/');
  await page.evaluate(async (bytes) => {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle('fixture-library', {
      create: true,
    });
    const write = async (
      dir: FileSystemDirectoryHandle,
      name: string,
      data: string | Uint8Array,
    ) => {
      const file = await dir.getFileHandle(name, { create: true });
      const out = await file.createWritable();
      await out.write(data as FileSystemWriteChunkType);
      await out.close();
    };
    const bgm = await directory.getDirectoryHandle('bgm', { create: true });
    const ambient = await directory.getDirectoryHandle('ambient', {
      create: true,
    });
    const tracks = [];
    for (let i = 0; i < 28; i++) {
      const id = `t${i}`;
      await write(bgm, `${id}.wav`, new Uint8Array(bytes));
      tracks.push({
        id,
        path: `bgm/${id}.wav`,
        title: `Synthetic ${i}`,
        album: 'Fixture',
        artist: 'Tests',
        source: 'user-supplied',
        license: 'cc0',
        attribution: null,
        cue: 'mystery',
        intensity: 1,
        setting: 'neutral',
        bpm: 60,
        vocals: false,
        mode: 'minor',
        loudness_lufs: -21,
        duration: 2,
        loop: [0.2, 1.8],
        intro_skip: 0.1,
        rating: 1,
        reviewed: true,
        tag_confidence: 1,
        tag_sources: ['features'],
      });
    }
    tracks.push({
      ...tracks[0],
      id: 'rejected',
      title: 'REJECTED',
      rating: -1,
    });
    await write(directory, 'library.json', JSON.stringify(tracks));
    await write(ambient, 'a.wav', new Uint8Array(bytes));
    await write(
      directory,
      'ambient.json',
      JSON.stringify([
        {
          id: 'a',
          path: 'ambient/a.wav',
          ambient: 'rain',
          duration: 2,
          loop: [0, 2],
          loudness_lufs: -30,
          reviewed: true,
          rating: 1,
        },
      ]),
    );
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () => directory,
      configurable: true,
    });
    const metrics = { decodes: 0 };
    Object.assign(window, { __audioMetrics: metrics });
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = async function (
      data: ArrayBuffer,
    ) {
      metrics.decodes++;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      return decode.call(this, data);
    };
    const starts: unknown[] = [];
    Object.assign(window, { __audioStarts: starts });
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (
      when = 0,
      offset = 0,
      duration?: number,
    ) {
      starts.push({
        loop: this.loop,
        start: this.loopStart,
        end: this.loopEnd,
        offset,
      });
      if (duration === undefined) return original.call(this, when, offset);
      return original.call(this, when, offset, duration);
    };
  }, tone());
  await page.getByRole('button', { name: 'Меню библиотеки' }).click();
  await settingsSection(page, 'Анализ сцен');
  await page.getByLabel('API-ключ Gemini', { exact: true }).fill('fixture-key');
  await page.getByLabel('Понимаю и разрешаю отправку текста').check();
  await page.getByLabel('Анализировать главы в фоне').check();
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: fixtureEpub(),
  });
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByText('Gemini', { exact: true })).toBeVisible({
    timeout: 15000,
  });
  await page
    .getByRole('button', { name: 'Настройки музыки и анализа' })
    .click();
  await page.getByRole('button', { name: 'Выбрать папку музыки' }).click();
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();
  await openPanel(page, 'Сцена / Музыка');
  await expect(
    page.getByRole('button', { name: 'Включить звук' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Включить звук' }).click();
  await expect(page.getByTestId('playing-track')).toContainText('Synthetic', {
    timeout: 15000,
  });
  // Observe several periodic ticks after slow startup, so transient playback cannot pass.
  await page.waitForTimeout(4000);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __audioMetrics: { decodes: number } })
          .__audioMetrics.decodes,
    ),
  ).toBe(1);
  await expect(page.getByText('Окружение: Дождь')).toBeVisible();
  const starts = await page.evaluate(
    () => (window as unknown as { __audioStarts: unknown[] }).__audioStarts,
  );
  expect(starts).toHaveLength(1);
  expect(starts).toEqual(
    expect.arrayContaining([{ loop: true, start: 0.2, end: 1.8, offset: 0.1 }]),
  );
  await expect(page.getByText('REJECTED', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => navigator.mediaSession.playbackState)).toBe(
    'playing',
  );
  await page
    .getByRole('button', { name: 'Настройки музыки и анализа' })
    .click();
  await settingsSection(page, 'Анализ сцен');
  await page.getByRole('button', { name: 'Аналитика и палитра' }).click();
  await page
    .getByRole('button', { name: 'Создать палитру', exact: true })
    .click();
  await expect(page.getByText('28 треков', { exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт demand.json' }).click();
  const path = await (await download).path();
  const { readFile } = await import('node:fs/promises');
  const demand = JSON.parse(await readFile(path!, 'utf8'));
  expect(demand.cue.mystery).toBe(1);
  expect(
    demand.suggested_palette.slots.reduce(
      (n: number, s: { count: number }) => n + s.count,
      0,
    ),
  ).toBe(32);
  expect(demand.leitmotif_candidates[0].name).toBe('Тестовый герой');
  expect(demand).not.toHaveProperty('chapter_summary');
  await page
    .getByRole('button', { name: 'Предложить для частых персонажей и мест' })
    .click();
  await expect(page.getByLabel('Лейтмотив: Тестовый герой')).toHaveValue('');
  await page.getByRole('button', { name: 'Закрыть аналитику' }).click();
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();
  await openPanel(page, 'Сцена / Музыка');
  await page.getByRole('button', { name: 'Пауза', exact: true }).click();
  expect(await page.evaluate(() => navigator.mediaSession.playbackState)).toBe(
    'paused',
  );
  await page.reload();
  await openPanel(page, 'Сцена / Музыка');
  await expect(
    page.getByRole('button', { name: 'Включить звук' }),
  ).toBeEnabled();
  await page
    .getByRole('button', { name: 'Настройки музыки и анализа' })
    .click();
  await settingsSection(page, 'Анализ сцен');
  await page.getByRole('button', { name: 'Аналитика и палитра' }).click();
  await expect(page.getByText('28 треков', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Лейтмотив: Тестовый герой')).toHaveValue('');
});
