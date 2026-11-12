import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { fixtureEpub } from './fixture';
import { openPanel } from './mobile-helpers';

/** A short generated sine tone; never real music. */
function tone(hz: number, seconds: number) {
  const rate = 8000;
  const samples = Math.round(rate * seconds);
  const buffer = Buffer.alloc(44 + samples * 2);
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
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    buffer.writeInt16LE(
      Math.round(Math.sin((i / rate) * Math.PI * 2 * hz) * 800),
      44 + i * 2,
    );
  return buffer;
}
/** 3 loops + 1 stinger, mapped onto the 2-chapter fixture EPUB (OEBPS/c1, c2). */
function album() {
  const track = (id: string, title: string, cue: string, loop = true) => ({
    id,
    title,
    file: `tracks/${id}.wav`,
    cue,
    duration: loop ? 2 : 0.5,
    loop,
    loop_start: 0,
    loop_end: loop ? 2 : null,
    intro_skip: 0,
    approved: true,
  });
  const library = [
    track('t1', 'Тон тайны', 'mystery'),
    track('t2', 'Тон величия', 'awe'),
    track('t3', 'Тон пути', 'travel'),
    track('s1', 'Удар', 'stinger', false),
  ];
  const map = {
    format: 'soundreader-ost-map/1',
    book: 'Тестовая история',
    unit: 'paragraph index within chapter (0-based)',
    chapters: [
      {
        ch: 1,
        // Prefix differs from the fixture's OEBPS/ on purpose.
        file: 'EPUB/c1.xhtml',
        paras: 45,
        scenes: [
          {
            p: 0,
            p_end: 0,
            cue: 'mystery',
            i: 1,
            role: [],
            track: 't1',
            ambient: null,
            stinger: null,
            crossfade_ms: 2000,
          },
          {
            p: 1,
            p_end: 44,
            cue: 'awe',
            i: 2,
            role: [],
            track: 't2',
            ambient: null,
            stinger: 's1',
            crossfade_ms: 3500,
          },
        ],
      },
      {
        ch: 2,
        file: 'EPUB/c2.xhtml',
        paras: 45,
        scenes: [
          {
            p: 0,
            p_end: 43,
            cue: 'travel',
            i: 1,
            role: [],
            track: 't3',
            ambient: null,
            stinger: null,
            crossfade_ms: 1200,
          },
          {
            p: 44,
            p_end: 44,
            cue: 'travel',
            i: 1,
            role: [],
            track: 'not_made_yet',
            ambient: null,
            stinger: null,
            crossfade_ms: 1200,
          },
        ],
      },
    ],
  };
  const files: Record<string, Uint8Array> = {
    'ost-album/library.json': strToU8(JSON.stringify(library)),
    'ost-album/chapters.json': strToU8(JSON.stringify(map)),
    'ost-album/player.html': strToU8('<html></html>'),
    'ost-album/tracks/t1.wav': tone(220, 2),
    'ost-album/tracks/t2.wav': tone(330, 2),
    'ost-album/tracks/t3.wav': tone(440, 2),
    'ost-album/tracks/s1.wav': tone(880, 0.5),
  };
  return files;
}
const transitions = (page: Page) => {
  const seen: { to: string; seconds: number; stinger?: string }[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('[ost] transition '))
      seen.push(JSON.parse(text.slice('[ost] transition '.length)));
  });
  return seen;
};
async function openAlbumSettings(page: Page) {
  await openPanel(page, 'Сцена / Музыка');
  await page.getByRole('button', { name: /^Настройки музыки/ }).click();
}

test('OST album: folder/ZIP import, map-driven scenes, stinger and chapter transition', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 412, height: 915 });
  const seen = transitions(page);
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: fixtureEpub(),
  });
  await openAlbumSettings(page);
  // ZIP first (Android fallback), then the folder picker replaces it.
  const files = album();
  await page.getByLabel('Альбом в ZIP или файлами').setInputFiles({
    name: 'ost-album.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(files)),
  });
  await expect(page.getByText('Альбом сохранён на устройстве.')).toBeVisible();
  const folder = info.outputPath('album');
  for (const [path, bytes] of Object.entries(files)) {
    const target = join(folder, path);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, bytes);
  }
  await page
    .getByLabel('Выбрать папку альбома')
    .setInputFiles(join(folder, 'ost-album'));
  await expect(page.getByTestId('album-summary')).toHaveText(
    /Треков: 3 · стингеров: 1 · глав: 2 · сцен: 4 · нет в альбоме: 1/,
  );
  const albums = await page.evaluate(async () => {
    const names: string[] = [];
    for await (const [name] of (
      await navigator.storage.getDirectory()
    ).entries())
      if (name.startsWith('ost-album-')) names.push(name);
    return names;
  });
  expect(albums).toHaveLength(1);
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();

  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('album-cue')).toHaveText('тайна');
  await expect(page.getByTestId('album-scene')).toContainText(
    'Глава 1 · сцена 1 из 2',
  );
  await page.getByRole('button', { name: 'Включить звук' }).click();
  await expect(page.getByTestId('playing-track')).toHaveText('Тон тайны');
  await page.getByRole('button', { name: 'Закрыть: Сцена и музыка' }).click();

  // Turn pages until the reading position enters scene 2 (map paragraph ≥ 1).
  await expect
    .poll(
      async () => {
        await page.getByRole('button', { name: 'Следующая страница' }).click();
        await page.waitForTimeout(700);
        return seen.map((t) => t.to).join(',');
      },
      { timeout: 20000, intervals: [100] },
    )
    .toContain('t2');
  expect(seen.find((t) => t.to === 't2')).toMatchObject({
    from: 't1',
    seconds: 3.5,
    stinger: 's1',
  });
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('album-cue')).toHaveText('величие');
  await expect(page.getByTestId('playing-track')).toHaveText('Тон величия');
  await page.getByRole('button', { name: 'Закрыть: Сцена и музыка' }).click();

  await openPanel(page, 'Оглавление');
  await page
    .getByRole('navigation', { name: 'Оглавление' })
    .getByRole('button', { name: /Глава 2/ })
    .click();
  await expect
    .poll(() => seen.map((t) => t.to).join(','), { timeout: 15000 })
    .toMatch(/t3$/);
  expect(seen.at(-1)).toMatchObject({ seconds: 1.2 });
  expect(seen.at(-1)?.stinger).toBeUndefined();
  if (!(await page.locator('.reader-top').isVisible()))
    await page
      .getByRole('button', { name: 'Показать панели чтения' })
      .press('Enter');
  await expect(page.getByTestId('now-playing')).toContainText(
    'Тон пути · путь',
  );
  // "Next track" leaves the map's choice until the next scene.
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('album-scene')).toContainText(
    'Глава 2 · сцена 1 из 2',
  );
  await page.getByRole('button', { name: 'Следующий трек' }).click();
  await expect(page.getByTestId('playing-track')).not.toHaveText('Тон пути');
});
