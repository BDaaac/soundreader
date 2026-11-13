import { settingsSection } from './mobile-helpers';
import { openPanel } from './mobile-helpers';
import { expect, test } from '@playwright/test';
import { fixtureEpub } from './fixture';
import { neutralAnalysis } from '../src/analysis/schema';
import type { Chapter } from '../src/core/model';
test('EPUB import, pagination, chapter navigation and reload restore position', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.locator('meta[http-equiv="Content-Security-Policy"]'),
  ).toHaveCount(0);
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: fixtureEpub(),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();

  const before = await page.getByTestId('position').textContent();
  await page.getByTestId('reader').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('position')).not.toHaveText(before!);
  const hostPage = await page.getByTestId('position').textContent();
  const frame = page.frames().find((f) => f.url().startsWith('blob:'))!;
  const body = frame.locator('body');
  await body.press('PageDown');
  await expect(page.getByTestId('position')).not.toHaveText(hostPage!);
  expect(
    await body.evaluate((element) => element.ownerDocument.compatMode),
  ).toBe('CSS1Compat');
  await openPanel(page, 'Оглавление');
  await expect(
    page.getByRole('navigation', { name: 'Оглавление' }).getByRole('button'),
  ).toHaveCount(2);
  await expect(page.locator('.toc button[aria-current]')).toHaveCount(1);
  await page
    .getByRole('navigation', { name: 'Оглавление' })
    .getByRole('button', { name: 'Глава 2', exact: true })
    .click();
  await expect(page.getByTestId('position')).toContainText('Раздел 2');
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect(page.getByTestId('position')).not.toHaveText(
    'Раздел 2 · Абзац 1',
  );
  const saved = await page.getByTestId('position').textContent();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await expect(page.getByTestId('position')).toHaveText(saved!);
  await page.getByRole('button', { name: 'Предыдущая страница' }).click();
  await expect(page.getByTestId('position')).not.toHaveText(saved!);
});
test('Gemini is mocked; scene panel and cached map survive reload', async ({
  page,
}) => {
  let requests = 0;
  await page.route('**/interactions', async (route) => {
    requests++;
    const request = route.request().postDataJSON() as {
      input: string;
      store: boolean;
    };
    expect(request.store).toBe(false);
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
      a.scenes[0].affect.primary_mood = 'mysterious';
      a.scenes[0].affect.tension = 0.65;
      a.scenes[0].narrative_context.setting_archetype = 'Тихий город';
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
        output_text: JSON.stringify(response),
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Меню библиотеки' }).click();
  await settingsSection(page, 'Анализ сцен');
  await page
    .getByLabel('API-ключ Gemini', { exact: true })
    .fill('test-key-not-a-secret');
  await page.getByLabel('Понимаю и разрешаю отправку текста').check();
  await page.getByLabel('Анализировать главы в фоне').check();
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: fixtureEpub(),
  });
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна', {
    timeout: 15000,
  });
  expect(requests).toBeGreaterThan(0);
  await expect(page.locator('.soundtrack-map')).toHaveCount(0);
  await expect(page.getByText('65%', { exact: true })).toBeVisible();
  await page.reload();
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна');
});

test('R3: failed section remains visible after reload and the UI retry resets it', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'retry.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Глава 1\nПервый абзац.\nВторой абзац.'),
  });
  await expect(page.getByTestId('position')).toContainText('Раздел 1');
  const readStatus = () =>
    page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open('soundreader');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      try {
        return await new Promise<string>((resolve, reject) => {
          const r = database.transaction('queue').objectStore('queue').getAll();
          r.onsuccess = () => resolve(r.result[0]?.status ?? '');
          r.onerror = () => reject(r.error);
        });
      } finally {
        database.close();
      }
    });
  await expect.poll(readStatus).toBe('pending');
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('soundreader');
      r.onsuccess = () => resolve(r.result);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction('queue', 'readwrite');
      const store = tx.objectStore('queue');
      const r = store.getAll();
      r.onsuccess = () =>
        store.put({
          ...r.result[0],
          status: 'blocked',
          transportFailures: 3,
          failure: 'Анализ раздела не удался после 3 попыток.',
        });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  });
  await page.reload();
  await openPanel(page, 'Сцена / Музыка');
  await page
    .getByRole('button', { name: 'Настройки музыки и анализа' })
    .click();
  await settingsSection(page, 'Анализ сцен');
  await expect(page.getByRole('alert')).toContainText('после 3 попыток');
  await page.getByRole('button', { name: /Повторить ошибки/ }).click();
  await expect.poll(readStatus).toBe('pending');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('analysis archive imports without provider requests and survives reload', async ({
  page,
}) => {
  const { parseBook } = await import('../src/import/parser');
  const bytes = fixtureEpub();
  const parsed = await parseBook(new Uint8Array(bytes), 'epub', 'fixture.epub');
  const archive = {
    format: 'soundreader-analysis',
    version: 1,
    bookHash: parsed.hash,
    model: 'gemini-3.5-flash-lite',
    promptVersion: 'archive-test',
    from: 1,
    to: parsed.chapters.length,
    sections: parsed.chapters.map((c) => {
      const analysis = neutralAnalysis(c as Chapter);
      analysis.scenes[0].affect.primary_mood = 'mysterious';
      return { section: c.index + 1, chapterHash: c.hash, analysis };
    }),
  };
  let requests = 0;
  await page.route('**/interactions', async (route) => {
    requests++;
    await route.abort();
  });
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: bytes,
  });
  await openPanel(page, 'Сцена / Музыка');
  await page
    .getByRole('button', { name: 'Настройки музыки и анализа' })
    .click();
  await settingsSection(page, 'Анализ сцен');
  await page.getByLabel('Импорт анализа JSON').setInputFiles({
    name: 'analysis.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(archive)),
  });
  await expect(
    page.getByText('Импортировано 2 разделов. Автоанализ выключен.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна');
  await page.reload();
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна');
  expect(requests).toBe(0);
});
