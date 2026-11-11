import { expect, test } from '@playwright/test';
import { fixtureEpub } from './fixture';
import { neutralAnalysis } from '../src/analysis/schema';
import type { Chapter } from '../src/core/model';
test('EPUB import, pagination, chapter navigation and reload restore position', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Добавить книгу')
    .setInputFiles({
      name: 'fixture.epub',
      mimeType: 'application/epub+zip',
      buffer: fixtureEpub(),
    });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await expect(
    page.getByRole('navigation', { name: 'Оглавление' }).getByRole('button'),
  ).toHaveCount(2);
  const before = await page.getByTestId('position').textContent();
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect(page.getByTestId('position')).not.toHaveText(before!);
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
    const chapterHash = request.input.match(/chapter_id: ([a-f0-9]+)/)![1];
    const count = Number(request.input.match(/Paragraphs: (\d+)/)![1]);
    const a = neutralAnalysis({
      hash: chapterHash,
      paragraphs: Array(count).fill('test'),
      wordCount: count,
    } as Chapter);
    a.scenes[0].affect.primary_mood = 'mysterious';
    a.scenes[0].affect.tension = 0.65;
    a.scenes[0].narrative_context.setting_archetype = 'Тихий город';
    await route.fulfill({
      json: {
        id: 'mock',
        object: 'interaction',
        status: 'completed',
        model: 'gemini-3.8-flash',
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: JSON.stringify(a) }],
          },
        ],
        output_text: JSON.stringify(a),
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByLabel('API-ключ Gemini').fill('test-key-not-a-secret');
  await page.getByLabel('Анализировать главы в фоне').check();
  await page.getByLabel('Понимаю и разрешаю отправку текста').check();
  await page.getByRole('button', { name: 'Сохранить настройки' }).click();
  await page
    .getByLabel('Добавить книгу')
    .setInputFiles({
      name: 'fixture.epub',
      mimeType: 'application/epub+zip',
      buffer: fixtureEpub(),
    });
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна', {
    timeout: 15000,
  });
  expect(requests).toBeGreaterThan(0);
  await expect(page.getByRole('img', { name: 'Тайна: 65%' })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна');
});
