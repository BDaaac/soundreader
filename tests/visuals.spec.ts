import { settingsSection } from './mobile-helpers';
import { mobileMusicFixture } from './music-fixture';
import { test, expect, devices } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fixtureEpub } from './fixture';
import { openPanel } from './mobile-helpers';

const themes = { light: 'День', sepia: 'Сепия', dark: 'Ночь', black: 'Чёрная' };
for (const [device, viewport] of Object.entries({
  pixel7: devices['Pixel 7'].viewport,
  iphone14: devices['iPhone 14'].viewport,
  desktop: { width: 1440, height: 1000 },
})) {
  for (const [theme, label] of Object.entries(themes)) {
    test(`fixture-only screenshots ${device} ${theme}`, async ({ page }) => {
      test.skip(
        !process.env.CAPTURE_UI,
        'Set CAPTURE_UI=1 to regenerate the reviewed fixture screenshots.',
      );
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await mkdir(`docs/screens/${device}`, { recursive: true });
      const shot = async (state: string) => {
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page.screenshot({
          path: `docs/screens/${device}/${theme}-${state}.png`,
        });
      };
      await page.goto('/');
      // Use the real settings persistence, before opening any generated book.
      await page.evaluate(async (theme) => {
        const database = await new Promise<IDBDatabase>((resolve) => {
          const r = indexedDB.open('soundreader');
          r.onsuccess = () => resolve(r.result);
        });
        await new Promise<void>((resolve, reject) => {
          const tx = database.transaction('settings', 'readwrite');
          tx.objectStore('settings').put({ key: 'reader', value: { theme } });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        database.close();
      }, theme);
      await page.reload();
      await expect(page.locator('.app')).toHaveClass(
        new RegExp(`theme-${theme}`),
      );
      await shot('empty');
      await page.getByLabel('Добавить книгу').setInputFiles({
        name: 'fixture.epub',
        mimeType: 'application/epub+zip',
        buffer: fixtureEpub(),
      });
      await expect(
        page.getByRole('button', { name: 'Следующая страница' }),
      ).toBeEnabled();
      await page.waitForTimeout(350);
      await shot('reader');
      await openPanel(page, 'Оформление');
      await expect(
        page.getByRole('button', { name: `${label}`, exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await shot('appearance');
      await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();
      await shot('chrome');
      await openPanel(page, 'Оглавление');
      await shot('contents');
      await page
        .getByRole('button', { name: 'Закрыть: Тестовая история' })
        .click();
      await openPanel(page, 'Сцена / Музыка');
      await shot('scene');
      await page
        .getByRole('heading', { name: 'Звучание книги' })
        .scrollIntoViewIfNeeded();
      await shot('music');
      await page
        .getByRole('button', { name: 'Настройки музыки и анализа' })
        .click();
      await page.getByLabel('Импортировать ZIP').setInputFiles({
        name: 'fixture.zip',
        mimeType: 'application/zip',
        buffer: mobileMusicFixture().zip,
      });
      await expect(
        page.getByText('Библиотека сохранена на устройстве.'),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Закрыть настройки' }).click();
      await openPanel(page, 'Сцена / Музыка');
      await expect(
        page.getByRole('button', { name: 'Включить звук' }),
      ).toBeEnabled();
      await page.getByRole('button', { name: 'Включить звук' }).click();
      await expect(page.getByTestId('playing-track')).toContainText(
        'Тихий берег',
      );
      await page.getByTestId('playing-track').scrollIntoViewIfNeeded();
      await shot('music-playing');
      await page
        .getByRole('button', { name: 'Настройки музыки и анализа' })
        .click();
      await settingsSection(page, 'Анализ сцен');
      await page.getByRole('button', { name: 'Аналитика и палитра' }).click();
      await shot('analytics');
      await page.getByRole('button', { name: 'Закрыть аналитику' }).click();
      await page.getByRole('button', { name: 'Закрыть настройки' }).click();
      await openPanel(page, 'Сцена / Музыка');
      await page
        .getByRole('button', { name: 'Закрыть: Сцена и музыка' })
        .click();
      await shot('mini-player');
      await page.getByRole('button', { name: 'Поиск в книге' }).click();
      await page.getByLabel('Текст или название главы').fill('город');
      await shot('book-search');
      await page
        .getByRole('button', { name: 'Закрыть: Поиск в книге' })
        .click();
      await page.getByRole('button', { name: 'Меню чтения' }).click();
      await shot('reader-menu');
      await page
        .getByRole('button', { name: 'Настройки', exact: true })
        .click();
      await shot('settings');
      await page.getByRole('button', { name: 'Закрыть настройки' }).click();
      await page.getByRole('button', { name: 'В библиотеку' }).click();
      await shot('library');
      await page.getByRole('button', { name: 'Показать сеткой' }).click();
      await page.getByRole('button', { name: 'Показать списком' }).click();
      await shot('list');
      await page
        .getByRole('button', { name: 'Меню книги: Тестовая история' })
        .click();
      await shot('book-menu');
      await page.getByRole('button', { name: 'Удалить книгу' }).click();
      await shot('delete-confirmation');
    });
  }
}
