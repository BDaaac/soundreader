import { test, expect, devices } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fixtureEpub } from './fixture';
import { openPanel, longPressText } from './mobile-helpers';
for (const [device, viewport] of Object.entries({
  pixel7: devices['Pixel 7'].viewport,
  desktop: { width: 1440, height: 1000 },
})) {
  for (const theme of ['light', 'dark'])
    test.describe(`${device} ${theme}`, () => {
      test.use({
        viewport,
        hasTouch: true,
        isMobile: device === 'pixel7',
        deviceScaleFactor: 1,
      });
      test('v2 generated fixture screens', async ({ page }) => {
        test.skip(
          !process.env.CAPTURE_V2,
          'Set CAPTURE_V2=1 for fixture captures.',
        );
        test.setTimeout(90000);
        await mkdir(`docs/screens/v2/${device}`, { recursive: true });
        const shot = async (name: string) => {
          await page.evaluate(() => document.fonts.ready);
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          ).toBe(true);
          await page.screenshot({
            path: `docs/screens/v2/${device}/${theme}-${name}.png`,
            animations: 'disabled',
          });
        };
        await page.goto('/');
        await page.getByLabel('Добавить книгу').setInputFiles({
          name: 'fixture.epub',
          mimeType: 'application/epub+zip',
          buffer: fixtureEpub(),
        });
        await openPanel(page, 'Оформление');
        await page
          .getByRole('button', {
            name: theme === 'light' ? 'День' : 'Ночь',
            exact: true,
          })
          .click();
        await page.locator('.sheet[open] .sheet-content').evaluate((el) => {
          el.scrollTop = 0;
        });
        await shot('reading-settings');
        await page.getByLabel('Не выключать экран').scrollIntoViewIfNeeded();
        await shot('reading-settings-bottom');
        await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();
        await shot('reader-chrome');
        await page.getByLabel('Показать панели чтения').focus();
        await page.getByLabel('Показать панели чтения').press('Enter');
        await page.getByLabel('Закладка на странице').click();
        await shot('reader-bookmark');
        await longPressText(page, 'epub');
        await shot('selection');
        await page
          .getByRole('button', { name: 'Заметка', exact: true })
          .click();
        await page
          .getByLabel('Заметка', { exact: true })
          .fill('Вернуться к этой мысли после главы.');
        await shot('quote-note');
        await page
          .getByRole('button', { name: 'Сохранить цитату и заметку' })
          .click();
        await page.waitForTimeout(2600);
        await shot('reader-highlight');
        await openPanel(page, 'Оглавление');
        await shot('contents');
        await page.getByRole('tab', { name: /Закладки/ }).click();
        await shot('bookmarks');
        await page.getByRole('tab', { name: /Цитаты/ }).click();
        await shot('quotes');
        await page.getByRole('button', { name: 'Закрыть: Оглавление' }).click();
        await openPanel(page, 'Сцена / Музыка');
        await shot('scene');
        await page
          .getByRole('heading', { name: 'Звучание книги' })
          .scrollIntoViewIfNeeded();
        await shot('playback');
        await page
          .getByRole('button', { name: 'Настройки музыки и анализа' })
          .click();
        await shot('settings');
        for (const [id, name] of [
          ['settings-analysis', 'settings-analysis'],
          ['settings-music', 'settings-music'],
          ['settings-storage', 'settings-storage'],
          ['settings-account', 'settings-account'],
        ]) {
          await page
            .locator(`#${id}`)
            .evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await shot(name);
        }
        await page.getByRole('button', { name: 'Закрыть настройки' }).click();
        await openPanel(page, 'Меню чтения');
        await page
          .getByRole('button', { name: 'Чтение вслух', exact: true })
          .click();
        await shot('read-aloud');
        await page
          .getByRole('button', { name: 'Закрыть: Чтение вслух' })
          .click();
        await page
          .getByRole('button', { name: 'В библиотеку', exact: true })
          .click();
        await shot('library-list');
        await page.getByRole('button', { name: 'Разделы библиотеки' }).click();
        await shot('drawer');
        await page
          .getByRole('button', { name: 'Закрыть: Разделы библиотеки' })
          .click();
        await page.getByLabel('В коллекцию: Тестовая история').click();
        await page.getByLabel('Новая коллекция').fill('У моря');
        await page.getByRole('button', { name: 'Создать и добавить' }).click();
        await expect(page.getByLabel('У моря', { exact: true })).toBeChecked();
        await shot('collection-membership');
        await page
          .getByRole('button', { name: 'Закрыть: В коллекцию' })
          .click();
        await page
          .getByRole('button', { name: 'Меню книги: Тестовая история' })
          .click();
        await shot('book-details');
        await page.getByRole('button', { name: 'Удалить…' }).click();
        await page
          .getByRole('button', { name: 'Удалить книгу', exact: true })
          .click();
        await page.getByRole('button', { name: 'Разделы библиотеки' }).click();
        await page.getByRole('button', { name: /Корзина 1/ }).click();
        await shot('trash');
        await page.getByLabel('Восстановить: Тестовая история').click();
        await page.getByRole('button', { name: 'Разделы библиотеки' }).click();
        await page.getByRole('button', { name: /Коллекции 1/ }).click();
        await shot('collections');
        await page
          .getByRole('button', { name: 'Изменить коллекцию: У моря' })
          .click();
        await shot('collection-edit');
      });
    });
}
