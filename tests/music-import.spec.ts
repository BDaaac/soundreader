import { test, expect } from '@playwright/test';
import { mobileMusicFixture } from './music-fixture';
import { openPanel } from './mobile-helpers';
for (const mode of ['zip', 'files'])
  test(`phone music import ${mode}, playback, lock, mini-player and reload`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await page.goto('/');
    await page.evaluate(() => {
      Object.defineProperty(window, 'showDirectoryPicker', {
        value: undefined,
        configurable: true,
      });
    });
    await page.getByLabel('Добавить книгу').setInputFiles({
      name: 'music.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Глава 1\n\n' + 'Тихий город у моря. '.repeat(80)),
    });
    await openPanel(page, 'Сцена / Музыка');
    const fixture = mobileMusicFixture();
    if (mode === 'zip')
      await page.getByLabel('Импортировать ZIP').setInputFiles({
        name: 'music.zip',
        mimeType: 'application/zip',
        buffer: fixture.zip,
      });
    else
      await page.getByLabel('Выбрать файлы библиотеки').setInputFiles(
        Object.entries(fixture.entries).map(([path, bytes]) => ({
          name: path.split('/').at(-1)!,
          mimeType: path.endsWith('.json') ? 'application/json' : 'audio/wav',
          buffer: Buffer.from(bytes),
        })),
      );
    await expect(
      page.getByText('Библиотека сохранена на устройстве.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Включить звук' }).click();
    await expect(page.getByTestId('playing-track')).toContainText(
      'Тихий берег',
    );
    await page.getByRole('button', { name: 'Удерживать текущий трек' }).click();
    await expect(
      page.getByRole('button', { name: 'Разрешить смену музыки' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Закрыть: Сцена и музыка' }).click();
    await expect(page.locator('.mini-player')).toBeVisible();
    await page.getByRole('button', { name: 'Приостановить музыку' }).click();
    await expect(
      page.getByRole('button', { name: 'Продолжить музыку' }),
    ).toBeVisible();
    await page.reload();
    await openPanel(page, 'Сцена / Музыка');
    await expect(
      page.getByRole('button', { name: 'Включить звук' }),
    ).toBeEnabled();
    await page.getByRole('button', { name: 'Включить звук' }).click();
    await expect(page.getByTestId('playing-track')).toContainText(
      'Тихий берег',
    );
  });
