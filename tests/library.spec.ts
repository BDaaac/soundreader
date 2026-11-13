import { test, expect } from '@playwright/test';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { fixtureEpub } from './fixture';
import { openPanel } from './mobile-helpers';
test('EPUB cover, long press, completed filter, list, search and confirmed removal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await page.goto('/');
  const files = unzipSync(fixtureEpub());
  files['OEBPS/book.opf'] = strToU8(
    strFromU8(files['OEBPS/book.opf']).replace(
      '<manifest>',
      '<manifest><item id="cover" href="cover.svg" media-type="image/svg+xml" properties="cover-image"/>',
    ),
  );
  files['OEBPS/cover.svg'] = strToU8(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#384b70"/><circle cx="100" cy="120" r="50" fill="#fff"/></svg>',
  );
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'cover.epub',
    mimeType: 'application/epub+zip',
    buffer: Buffer.from(zipSync(files)),
  });
  await openPanel(page, 'Оглавление');
  await page.getByRole('button', { name: 'Закрыть: Тестовая история' }).click();
  await page.getByRole('button', { name: 'В библиотеку' }).click();
  await expect(page.locator('.book-cover img')).toBeVisible();
  const card = page.getByRole('button', {
    name: 'Читать: Тестовая история',
    exact: true,
  });
  await card.hover();
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  await expect(page.getByRole('dialog', { name: 'О книге' })).toBeVisible();
  await page.getByRole('button', { name: 'Отметить прочитанной' }).click();
  await page.getByLabel('Разделы библиотеки', { exact: true }).click();
  await page.getByRole('button', { name: /Прочитано 1/ }).click();
  await expect(card).toBeVisible();
  await page.getByRole('button', { name: 'Показать сеткой' }).click();
  await page.getByRole('button', { name: 'Показать списком' }).click();
  await expect(page.locator('.books')).toHaveClass(/books-list/);
  await page.getByRole('button', { name: 'Поиск книг' }).click();
  await page.getByLabel('Поиск в библиотеке').fill('нет совпадения');
  await expect(page.getByText('Здесь пока нет книг')).toBeVisible();
  await page.getByLabel('Поиск в библиотеке').fill('Тестовая');
  await page
    .getByRole('button', { name: 'Меню книги: Тестовая история' })
    .click();
  await page.getByRole('button', { name: 'Удалить книгу' }).click();
  await page.getByRole('button', { name: 'Оставить книгу' }).click();
  await expect(
    page.getByRole('button', { name: 'Оставить книгу' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Удалить книгу' }).click();
  await page
    .getByRole('button', { name: 'Удалить книгу', exact: true })
    .click();
  await expect(card).toHaveCount(0);
});

test('wake lock is requested on opt-in and released on leaving the reader', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, { wakeMetrics: { requests: 0, releases: 0 } });
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: async () => {
          const metrics = (
            window as unknown as {
              wakeMetrics: { requests: number; releases: number };
            }
          ).wakeMetrics;
          metrics.requests++;
          return {
            release: async () => {
              metrics.releases++;
            },
          };
        },
      },
      configurable: true,
    });
  });
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'wake.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Глава 1\n\nПроверка экрана.'),
  });
  await openPanel(page, 'Оформление');
  await page.getByLabel('Не выключать экран').check();
  await expect(page.getByText('Экран остаётся включённым.')).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();
  await page.getByRole('button', { name: 'В библиотеку' }).click();
  expect(
    await page.evaluate(
      () => (window as unknown as { wakeMetrics: unknown }).wakeMetrics,
    ),
  ).toEqual({ requests: 1, releases: 1 });
});
