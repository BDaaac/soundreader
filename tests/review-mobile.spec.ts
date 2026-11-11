import { test, expect, devices } from '@playwright/test';
import { fixtureEpub } from './fixture';
import { openPanel } from './mobile-helpers';
import { touchSwipe } from './touch';
test.use({
  viewport: devices['Pixel 7'].viewport,
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
});
for (const reducedMotion of ['no-preference', 'reduce'] as const)
  test(`real touch consecutive edge/text taps and bidirectional swipes: ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/');
    await page.getByLabel('Добавить книгу').setInputFiles({
      name: 'touch.epub',
      mimeType: 'application/epub+zip',
      buffer: fixtureEpub(),
    });
    await expect(
      page.getByRole('button', { name: 'Следующая страница' }),
    ).toBeEnabled();
    const cdp = await page.context().newCDPSession(page);
    const { width, height } = page.viewportSize()!;
    const position = page.getByTestId('position');
    for (const x of [width - 10, width - 60])
      for (let i = 0; i < 5; i++) {
        const before = await position.textContent();
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y: height * 0.6 }],
        });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        });
        await expect(position).not.toHaveText(before!);
        await page.waitForTimeout(350);
      }
    const original = await position.textContent();
    for (const direction of [1, -1])
      for (let i = 0; i < 3; i++) {
        const before = await position.textContent();
        await touchSwipe(
          cdp,
          direction === 1 ? 300 : 100,
          direction === 1 ? 100 : 300,
          height * 0.6,
        );
        await expect(position).not.toHaveText(before!);
        await page.waitForTimeout(350);
      }
    await expect(position).toHaveText(original!);
    const before = await position.textContent();
    await touchSwipe(cdp, 280, 200, height * 0.6);
    await expect(position).not.toHaveText(before!);
    await expect(page.locator('.reader-top')).toHaveCount(0);
    // Preference changes update the existing renderer without another style edit.
    await page.emulateMedia({
      reducedMotion: reducedMotion === 'reduce' ? 'no-preference' : 'reduce',
    });
    await expect
      .poll(() =>
        page
          .locator('foliate-view')
          .evaluate((e) =>
            (
              e as HTMLElement & { renderer: HTMLElement }
            ).renderer.hasAttribute('animated'),
          ),
      )
      .toBe(reducedMotion === 'reduce');
  });
test('cold start Back returns home, backdrop dismisses, in-app home consumes reader entry', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'cold.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Глава 1\n\n' + 'Тихая история. '.repeat(100)),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  const fresh = await context.newPage();
  await fresh.goto('/');
  await expect(fresh.getByTestId('reader')).toBeVisible();
  await fresh.goBack();
  await expect(
    fresh.getByRole('heading', { name: 'Библиотека' }),
  ).toBeVisible();
  await fresh.getByRole('button', { name: 'Читать: cold' }).click();
  await openPanel(fresh, 'Оформление');
  const rect = await fresh
    .getByRole('dialog', { name: 'Оформление' })
    .boundingBox();
  await fresh.touchscreen.tap(200, Math.max(1, rect!.y - 10));
  await expect(fresh.getByRole('dialog')).toHaveCount(0);
  await fresh
    .getByRole('button', { name: 'В библиотеку', exact: true })
    .click();
  await expect
    .poll(() => fresh.evaluate(() => history.state?.reader ?? null))
    .toBe(null);
  await fresh.goBack();
  await expect(fresh).toHaveURL('about:blank');
});

test('slider previews until release, last page completes book, sorting exposes selection', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Добавить книгу')
    .setInputFiles({
      name: 'finish.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        Array.from(
          { length: 10 },
          (_, i) => `Глава ${i + 1}\n\nКороткая глава.\n\n`,
        ).join(''),
      ),
    });
  await openPanel(page, 'Оформление');
  await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();
  const slider = page.getByRole('slider', { name: 'Положение в книге' });
  const before = await page.getByTestId('position').textContent();
  for (const value of ['2', '5', '9']) await slider.fill(value);
  await expect(page.getByTestId('position')).toHaveText(before!);
  await expect(page.locator('.progress-caption')).toContainText('Глава 10');
  await slider.dispatchEvent('pointerup');
  await expect(page.getByTestId('position')).toContainText('Раздел 10');
  await page.getByRole('button', { name: 'В библиотеку', exact: true }).click();
  await page.getByRole('button', { name: 'Прочитано', exact: true }).click();
  await expect(page.getByText('100% прочитано')).toBeVisible();
  await page.getByRole('button', { name: 'Сортировка книг' }).click();
  await expect(
    page.getByRole('button', { name: '✓ Сначала новые' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'По названию', exact: true }).click();
  await page.getByRole('button', { name: 'Сортировка книг' }).click();
  await expect(
    page.getByRole('button', { name: '✓ По названию' }),
  ).toHaveAttribute('aria-pressed', 'true');
});
test('desktop arrow click leaves keyboard paging available', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await page
    .getByLabel('Добавить книгу')
    .setInputFiles({
      name: 'keys.epub',
      mimeType: 'application/epub+zip',
      buffer: fixtureEpub(),
    });
  await page.getByTestId('reader').focus();
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await page.waitForTimeout(400);
  const before = await page.getByTestId('position').textContent();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('position')).not.toHaveText(before!);
});
test('long-book search yields to input and cancels obsolete results', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Добавить книгу')
    .setInputFiles({
      name: 'search.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        Array.from(
          { length: 2061 },
          (_, i) =>
            `Глава ${i + 1}\n\n${'Вымышленная история. '.repeat(80)}\n\n`,
        ).join(''),
      ),
    });
  await openPanel(page, 'Поиск в книге');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate(() => {
    Object.assign(window, { longTasks: [] });
    new PerformanceObserver((list) =>
      (window as unknown as { longTasks: number[] }).longTasks.push(
        ...list.getEntries().map((e) => e.duration),
      ),
    ).observe({ type: 'longtask', buffered: false });
  });
  const input = page.getByRole('searchbox');
  await input.fill('фыв');
  await page.waitForTimeout(300);
  await input.fill('Глава 2061');
  await expect(page.locator('.search-result')).toHaveCount(1);
  await expect(page.locator('.search-result')).toContainText('Глава 2061');
  const tasks = await page.evaluate(
    () => (window as unknown as { longTasks: number[] }).longTasks,
  );
  expect(Math.max(0, ...tasks)).toBeLessThan(500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
});
