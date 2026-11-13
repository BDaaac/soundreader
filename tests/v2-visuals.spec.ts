import { settingsSection } from './mobile-helpers';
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
        await page.getByLabel('Закладка на странице').click();
        await shot('reader-bookmark');
        await page.getByLabel('Показать панели чтения').focus();
        await page.getByLabel('Показать панели чтения').press('Enter');
        await shot('reading');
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
        await page
          .getByRole('button', { name: 'Закрыть: Тестовая история' })
          .click();
        await openPanel(page, 'Сцена / Музыка');
        await shot('scene');
        await page
          .getByRole('heading', { name: 'Звучание книги' })
          .scrollIntoViewIfNeeded();
        await shot('playback');
        await page
          .getByRole('button', { name: 'Настройки музыки и анализа' })
          .click();
        await page.getByLabel('Назад к настройкам').click();
        await shot('settings');
        for (const [id, name] of [
          ['settings-reading', 'settings-reading'],
          ['settings-appearance', 'settings-appearance'],
          ['settings-analysis', 'settings-analysis'],
          ['settings-music', 'settings-music'],
          ['settings-storage', 'settings-storage'],
          ['settings-account', 'settings-account'],
        ]) {
          await settingsSection(
            page,
            (
              {
                'settings-reading': 'Чтение',
                'settings-appearance': 'Внешний вид',
                'settings-analysis': 'Анализ сцен',
                'settings-music': 'Музыка',
                'settings-storage': 'Хранилище',
                'settings-account': 'Аккаунт',
              } as Record<string, string>
            )[id],
          );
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
        await page.getByRole('button', { name: 'Удалить книгу' }).click();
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
test.describe('user target reference layout', () => {
  test.use({
    viewport: devices['Pixel 7'].viewport,
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });
  test('sepia reading chrome and compact popover', async ({ page }) => {
    test.skip(!process.env.CAPTURE_V2, 'Optional fixture captures');
    await page.goto('/');
    await page.getByLabel('Добавить книгу').setInputFiles({
      name: 'target.epub',
      mimeType: 'application/epub+zip',
      buffer: fixtureEpub(),
    });
    await expect(
      page.getByRole('button', { name: 'Следующая страница' }),
    ).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: 'docs/screens/v2/pixel7/target-sepia-reading.png',
      animations: 'disabled',
    });
    await openPanel(page, 'Оформление');
    await page.getByLabel('Закрыть: Оформление').click();
    await page.screenshot({
      path: 'docs/screens/v2/pixel7/target-sepia-chrome.png',
      animations: 'disabled',
    });
    await openPanel(page, 'Оформление');
    await page.screenshot({
      path: 'docs/screens/v2/pixel7/target-sepia-popover.png',
      animations: 'disabled',
    });
  });
});
