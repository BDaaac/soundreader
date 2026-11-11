import { test, expect, devices } from '@playwright/test';
import { fixtureEpub } from './fixture';
import { openPanel } from './mobile-helpers';

for (const device of ['Pixel 7', 'iPhone 14'] as const) {
  test.describe(device, () => {
    test.use({
      viewport: devices[device].viewport,
      userAgent: devices[device].userAgent,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    test('tap, swipe, live typography, chapter jump, restore and scene sheet', async ({
      page,
    }) => {
      await page.goto('/');
      await page.getByLabel('Добавить книгу').setInputFiles({
        name: 'fixture.epub',
        mimeType: 'application/epub+zip',
        buffer: fixtureEpub(),
      });
      await expect(
        page.getByRole('button', { name: 'Следующая страница' }),
      ).toBeEnabled();
      await expect(page.locator('.reader-top')).toHaveCount(0);
      const view = page.viewportSize()!;
      await page.touchscreen.tap(view.width / 2, view.height / 2);
      await expect(page.locator('.reader-top')).toBeVisible();
      const before = await page.getByTestId('position').textContent();
      await page.touchscreen.tap(view.width - 15, view.height * 0.65);
      await expect(page.getByTestId('position')).not.toHaveText(before!);
      await page
        .getByRole('button', { name: 'Оформление', exact: true })
        .click();
      const size = page.getByRole('slider', { name: 'Размер шрифта' });
      await size.fill('26');
      await expect(page.locator('.reading-settings output').first()).toHaveText(
        '26',
      );
      await page
        .getByRole('button', { name: 'Аа Чёрная', exact: true })
        .click();
      await expect(page.locator('.reading')).toHaveClass(/theme-black/);
      await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();
      const frame = page.frames().find((f) => f.url().startsWith('blob:'))!;
      await expect
        .poll(() =>
          frame.locator('body').evaluate((e) => getComputedStyle(e).fontSize),
        )
        .toBe('26px');
      await openPanel(page, 'Оглавление');
      await page.getByRole('button', { name: 'Глава 2', exact: true }).click();
      await expect(page.getByTestId('position')).toContainText('Раздел 2');
      await page.touchscreen.tap(view.width - 15, view.height * 0.65);
      const saved = await page.getByTestId('position').textContent();
      await page.reload();
      await expect(page.getByTestId('position')).toHaveText(saved!);
      await openPanel(page, 'Сцена / Музыка');
      await expect(
        page.getByRole('dialog', { name: 'Сцена и музыка' }),
      ).toBeVisible();
      await expect(page.getByTestId('scene-mood')).toBeVisible();
      await page
        .getByRole('button', { name: 'Закрыть: Сцена и музыка' })
        .click();
      // Pointer swipe from text (not a transparent overlay).
      const old = await page.getByTestId('position').textContent();
      await page.mouse.move(view.width * 0.7, view.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(view.width * 0.3, view.height * 0.5, { steps: 8 });
      await page.mouse.up();
      // Mouse dragging selects text by design; touch-style pointer events exercise the swipe handler.
      const restoredFrame = page
        .frames()
        .find((f) => f.url().startsWith('blob:'))!;
      await restoredFrame.locator('body').evaluate((e) => {
        e.ownerDocument.getSelection()?.removeAllRanges();
        e.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            clientX: 280,
            clientY: 300,
            button: 0,
            pointerType: 'touch',
          }),
        );
        e.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            clientX: 100,
            clientY: 300,
            button: 0,
            pointerType: 'touch',
          }),
        );
      });
      await expect(page.getByTestId('position')).not.toHaveText(old!);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });
  });
}

test('2061 chapters remain virtualized, searchable and navigable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 851 });
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'many.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      Array.from(
        { length: 2061 },
        (_, i) => `Глава ${i + 1}\n\nВымышленный текст главы ${i + 1}.\n\n`,
      ).join(''),
    ),
  });
  await openPanel(page, 'Оглавление');
  expect(await page.locator('.toc button').count()).toBeLessThanOrEqual(24);
  await page.getByLabel('Найти главу').fill('2061');
  await page.getByRole('button', { name: 'Глава 2061', exact: true }).click();
  await expect(page.getByTestId('position')).toContainText('Раздел 2061');
  await openPanel(page, 'Оглавление');
  await expect(page.locator('.toc button[aria-current]')).toBeVisible();
  expect(await page.locator('.toc button').count()).toBeLessThanOrEqual(24);
});

test('Android back dismisses sheets before the book and landscape stays usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'back.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Глава 1\n\n' + 'Вымышленная история. '.repeat(100)),
  });
  await openPanel(page, 'Оформление');
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('reader')).toBeVisible();
  await openPanel(page, 'Оглавление');
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openPanel(page, 'Сцена / Музыка');
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.setViewportSize({ width: 839, height: 412 });
  await openPanel(page, 'Оформление');
  await expect(
    page.getByRole('slider', { name: 'Размер шрифта' }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.goBack();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Библиотека' })).toBeVisible();
  await page.getByRole('button', { name: 'Меню книги: back' }).click();
  await page
    .getByRole('button', { name: 'Открыть книгу', exact: true })
    .click();
  await expect(page.getByTestId('reader')).toBeVisible();
});
