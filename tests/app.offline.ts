import { openPanel } from './mobile-helpers';
import { test, expect } from '@playwright/test';
import { fixtureEpub } from './fixture';
test('production PWA reads an imported EPUB after an offline reload', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(
    page.locator('meta[http-equiv="Content-Security-Policy"]'),
  ).toHaveCount(1);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: fixtureEpub(),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect(page.getByTestId('position')).not.toHaveText(
    'Раздел 1 · Абзац 1',
  );
  const saved = await page.getByTestId('position').textContent();
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await expect(page.getByTestId('position')).toHaveText(saved!);
  await openPanel(page, 'Оглавление');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Глава 2', exact: true })
    .click();
  await expect(page.getByTestId('position')).toContainText('Раздел 2');
});

test('installed-app share target stores and opens a book; manifest advertises formats', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const manifest = await (
    await page.request.get('/manifest.webmanifest')
  ).json();
  expect(manifest.share_target.method).toBe('POST');
  expect(manifest.file_handlers[0].accept['application/epub+zip']).toEqual([
    '.epub',
  ]);
  const url = await page.evaluate(async () => {
    const form = new FormData();
    form.append(
      'book',
      new File(
        ['Глава 1\n\nВымышленная книга из меню поделиться.'],
        'shared.txt',
        { type: 'text/plain' },
      ),
    );
    const response = await fetch('/share-book', { method: 'POST', body: form });
    return response.url;
  });
  await page.goto(url);
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await expect(page.locator('.txt-flow')).toContainText('Вымышленная книга');
  expect(
    await page.evaluate(
      async () =>
        (await (await caches.open('soundreader-shared-books')).keys()).length,
    ),
  ).toBe(0);
});
