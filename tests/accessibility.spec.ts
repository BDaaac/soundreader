import { test, expect } from '@playwright/test';
import { openPanel } from './mobile-helpers';
test('four themes meet AA token contrast and reading controls have 44 px targets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 851 });
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'contrast.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      'Глава 1\n\nВымышленный текст для проверки оформления.',
    ),
  });
  await openPanel(page, 'Оформление');
  for (const theme of ['День', 'Сепия', 'Ночь', 'Чёрная']) {
    await page.getByRole('button', { name: `${theme}`, exact: true }).click();
    const ratios = await page.locator('.app').evaluate((e) => {
      const style = getComputedStyle(e);
      const luminance = (hex: string) => {
        let v = hex.trim().slice(1);
        if (v.length === 3)
          v = v
            .split('')
            .map((c) => c + c)
            .join('');
        const rgb = [0, 2, 4]
          .map((i) => parseInt(v.slice(i, i + 2), 16) / 255)
          .map((c) =>
            c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
          );
        return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      };
      const result: Record<string, number> = {};
      for (const fg of ['--text', '--muted', '--accent', '--danger'])
        for (const bg of ['--bg', '--surface']) {
          const a = luminance(style.getPropertyValue(fg)),
            b = luminance(style.getPropertyValue(bg));
          result[`${fg}/${bg}`] =
            (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        }
      return result;
    });
    for (const [pair, ratio] of Object.entries(ratios))
      expect(ratio, `${theme} ${pair}`).toBeGreaterThanOrEqual(4.5);
  }
  const undersized = await page
    .locator(
      '.sheet[open] button,.sheet[open] select,.sheet[open] input:not([type=checkbox])',
    )
    .evaluateAll((elements) =>
      elements
        .filter((e) => {
          if (!e.checkVisibility()) return false;
          const r = e.getBoundingClientRect();
          return r.width < 44 || r.height < 44;
        })
        .map((e) => e.getAttribute('aria-label') || e.textContent),
    );
  expect(undersized).toEqual([]);
  expect(
    await page
      .getByRole('dialog')
      .evaluate((e) => e.contains(document.activeElement)),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Оформление', exact: true }),
  ).toBeFocused();
});
