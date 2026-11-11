import { openPanel } from './mobile-helpers';
import { test, expect } from '@playwright/test';
test('TXT paginates a long paragraph and restores a character offset', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'long.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      'Глава 1\n\n' + 'Тихий город стоит у берега моря. '.repeat(500),
    ),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  const initial = await page.getByTestId('position').textContent();
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect(page.getByTestId('position')).not.toHaveText(initial!);
  const saved = await page.getByTestId('position').textContent();
  await page.reload();
  await expect(page.getByTestId('position')).toHaveText(saved!);
  await page.getByRole('button', { name: 'Предыдущая страница' }).click();
  await expect(page.getByTestId('position')).toHaveText(initial!);
  await openPanel(page, 'Оформление');
  await page.getByRole('button', { name: 'Аа Ночь', exact: true }).click();
  await expect(page.locator('.reading')).toHaveClass(/theme-dark/);
});
test('FB2 opens with two chapters and navigates through foliate', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'small.fb2',
    mimeType: 'application/x-fictionbook+xml',
    buffer: Buffer.from(
      '<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Тест FB2</book-title><lang>ru</lang></title-info></description><body><section><title><p>Первая глава</p></title><p>Тестовая строка.</p></section><section><title><p>Вторая глава</p></title><p>Другая тестовая строка.</p></section></body></FictionBook>',
    ),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await openPanel(page, 'Оглавление');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Вторая глава' })
    .click();
  await expect(page.getByTestId('position')).toContainText('Раздел 2');
});
