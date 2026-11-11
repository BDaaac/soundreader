import { expect, type Page } from '@playwright/test';
export async function openPanel(page: Page, name: string) {
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  if (!(await page.locator('.reader-top').isVisible())) {
    const control = page.getByRole('button', {
      name: 'Показать панели чтения',
    });
    await control.focus();
    await control.press('Enter');
  }
  await page.getByRole('button', { name, exact: true }).click();
}
