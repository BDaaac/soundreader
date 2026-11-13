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

export async function longPressText(
  page: Page,
  format: 'txt' | 'epub' | 'fb2',
) {
  const point = await page.getByTestId('reader').evaluate((host, format) => {
    const view = host.querySelector('foliate-view') as HTMLElement & {
      renderer: { getContents(): { doc: Document }[] };
    };
    const doc =
      format !== 'txt' ? view.renderer.getContents()[0].doc : document;
    const root = format !== 'txt' ? doc.body : host.querySelector('.txt-flow')!;
    const p = root.querySelectorAll('p')[format !== 'txt' ? 0 : 1];
    const node = p.firstChild!;
    const range = doc.createRange();
    range.setStart(node, 0);
    range.setEnd(node, Math.min(6, node.textContent!.length));
    const rect = range.getBoundingClientRect();
    const frame = doc.defaultView?.frameElement?.getBoundingClientRect();
    return {
      x: rect.left + Math.min(20, rect.width / 2) + (frame?.left ?? 0),
      y: rect.top + rect.height / 2 + (frame?.top ?? 0),
    };
  }, format);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [point],
  });
  await page.waitForTimeout(850);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await expect(
    page.getByRole('toolbar', { name: 'Выделенный текст' }),
  ).toBeVisible();
}
export async function settingsSection(page: Page, name: string) {
  if (await page.getByLabel('Назад к настройкам').isVisible())
    await page.getByLabel('Назад к настройкам').click();
  await page
    .getByRole('navigation', { name: 'Разделы настроек' })
    .getByRole('button', { name: new RegExp(name) })
    .click();
}
