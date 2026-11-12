import { test, expect, devices, type Page } from '@playwright/test';
import { fixtureEpub } from './fixture';
import { openPanel, longPressText } from './mobile-helpers';
import { zipSync, strToU8 } from 'fflate';

test.use({
  viewport: devices['Pixel 7'].viewport,
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
});
async function importFixture(page: Page, format: 'txt' | 'epub' | 'fb2') {
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: `fixture.${format}`,
    mimeType: format === 'txt' ? 'text/plain' : 'application/epub+zip',
    buffer:
      format === 'epub'
        ? fixtureEpub()
        : format === 'fb2'
          ? Buffer.from(
              '<?xml version="1.0"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Тест</book-title><lang>ru</lang></title-info></description><body><section><title><p>Глава 1</p></title><p>Вымышленная история о море и городе.</p></section></body></FictionBook>',
            )
          : Buffer.from(
              'Глава 1\n\n' +
                'Вымышленная история о море и городе. '.repeat(100),
            ),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
}
for (const format of ['txt', 'epub', 'fb2'] as const)
  test(`native touch ${format} selection quote reload highlight and bookmark`, async ({
    page,
  }) => {
    await importFixture(page, format);
    await longPressText(page, format);
    await page.getByRole('button', { name: 'Цитата', exact: true }).tap();
    await expect(page.getByRole('status')).toContainText('Цитата сохранена');
    await page.getByRole('button', { name: 'Закладка на странице' }).tap();
    await expect(
      page.getByRole('button', { name: 'Закладка на странице' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Следующая страница' }),
    ).toBeEnabled();
    await expect
      .poll(() =>
        page.getByTestId('reader').evaluate((host, format) => {
          const view = host.querySelector('foliate-view') as HTMLElement & {
            renderer: { getContents(): { doc: Document }[] };
          };
          const doc =
            format !== 'txt' ? view.renderer.getContents()[0]?.doc : document;
          return (
            (
              doc?.defaultView as unknown as {
                CSS: { highlights: Map<string, Set<Range>> };
              }
            )?.CSS.highlights.get('saved-quotes')?.size ?? 0
          );
        }, format),
      )
      .toBe(1);
    await expect(
      page.getByRole('button', { name: 'Закладка на странице' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await openPanel(page, 'Оглавление');
    await page.getByRole('tab', { name: /Цитаты/ }).tap();
    await expect(page.locator('.annotation-card')).toHaveCount(1);
    await page.getByRole('button', { name: 'Редактировать заметку' }).tap();
    await page.getByLabel('Заметка к цитате').fill('Моя заметка');
    await page.getByRole('button', { name: 'Сохранить заметку' }).tap();
    await expect(page.locator('.annotation-note')).toHaveText('Моя заметка');
    await page.getByRole('tab', { name: /Закладки/ }).tap();
    await expect(page.locator('.annotation-card')).toHaveCount(1);
    await page.locator('.annotation-jump').tap();
    await expect(page.getByRole('dialog', { name: 'Оглавление' })).toHaveCount(
      0,
    );
  });

test('drawer, favourites, collections, trash restore and clean settings boundary', async ({
  page,
}) => {
  await importFixture(page, 'txt');
  await openPanel(page, 'Сцена / Музыка');
  const scene = page.getByRole('dialog', { name: 'Сцена и музыка' });
  await expect(scene.locator('input[type=file]')).toHaveCount(0);
  await expect(
    scene.getByRole('button', { name: /анализировать|Импорт/ }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Настройки музыки и анализа' }).tap();
  for (const name of [
    'Чтение',
    'Внешний вид',
    'Анализ сцен',
    'Музыка',
    'Хранилище',
  ])
    await expect(
      page
        .getByRole('navigation', { name: 'Разделы настроек' })
        .getByRole('link', { name, exact: true }),
    ).toBeVisible();
  await expect(page.getByLabel('Импорт анализа JSON')).toHaveCount(1);
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();
  await page.getByRole('button', { name: 'В библиотеку', exact: true }).click();
  await expect(page.locator('.books')).toHaveClass(/books-list/);
  await page.getByLabel('Избранное: fixture').tap();
  await page.getByLabel('В коллекцию: fixture').tap();
  await page.getByLabel('Новая коллекция').fill('Море');
  await page.getByRole('button', { name: 'Создать и добавить' }).tap();
  await expect(page.getByLabel('Море', { exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Закрыть: В коллекцию' }).tap();
  await page.getByLabel('Разделы библиотеки', { exact: true }).tap();
  await page.getByRole('button', { name: /Избранное 1/ }).tap();
  await expect(page.locator('.book-card')).toHaveCount(1);
  await page.getByLabel('Меню книги: fixture').tap();
  await page.getByRole('button', { name: 'Удалить…' }).tap();
  await page.getByRole('button', { name: 'Удалить книгу', exact: true }).tap();
  await expect(page.locator('.book-card')).toHaveCount(0);
  await page.getByLabel('Разделы библиотеки', { exact: true }).tap();
  await page.getByRole('button', { name: /Корзина 1/ }).tap();
  await page.getByLabel('Восстановить: fixture').tap();
  await expect(page.locator('.book-card')).toHaveCount(0);
  await page.getByLabel('Разделы библиотеки', { exact: true }).tap();
  await page.getByRole('button', { name: /Коллекции 1/ }).tap();
  await page.getByRole('button', { name: 'Море 1' }).tap();
  await expect(page.locator('.book-card')).toHaveCount(1);
});

test('FB2 ZIP and generated comic import', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.fb2.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({
        'book.fb2': strToU8(
          '<?xml version="1.0"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Архив</book-title><lang>ru</lang></title-info></description><body><section><title><p>Глава 1</p></title><p>Вымышленный текст.</p></section></body></FictionBook>',
        ),
      }),
    ),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await openPanel(page, 'Меню чтения');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'В библиотеку' })
    .click();
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=',
    'base64',
  );
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'comic.cbz',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ '01.png': png, '02.png': png })),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect(page.getByTestId('position')).toContainText('Раздел 2');
});

test('reading mode persists and read-aloud highlights sentences with a mocked device voice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const spoken: SpeechSynthesisUtterance[] = [];
    Object.assign(window, {
      SpeechSynthesisUtterance: class {
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      },
    });
    Object.assign(window, { spoken });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [
          {
            name: 'Русский тестовый голос',
            voiceURI: 'fixture-ru',
            lang: 'ru-RU',
          },
        ],
        addEventListener() {},
        removeEventListener() {},
        cancel() {},
        pause() {},
        resume() {},
        paused: false,
        speak: (utterance: SpeechSynthesisUtterance) => {
          spoken.push(utterance);
          setTimeout(
            () =>
              utterance.onstart?.call(
                utterance,
                new Event('start') as SpeechSynthesisEvent,
              ),
            0,
          );
        },
      },
    });
  });
  await importFixture(page, 'txt');
  await openPanel(page, 'Оформление');
  await page.getByLabel('Режим чтения').selectOption('scroll');
  await page.getByRole('slider', { name: 'Толщина шрифта' }).fill('700');
  await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();
  await expect(page.locator('.txt-viewport')).toHaveCSS('overflow-y', 'auto');
  await page.reload();
  await expect(page.locator('.txt-viewport')).toHaveCSS('overflow-y', 'auto');
  await expect(page.locator('.txt-flow')).toHaveCSS('font-weight', '700');
  await openPanel(page, 'Меню чтения');
  await page.getByRole('button', { name: 'Чтение вслух', exact: true }).click();
  await page.getByLabel('Русский голос').selectOption('fixture-ru');
  await page.getByRole('button', { name: 'Читать вслух', exact: true }).click();
  await expect(page.getByText('Читаем вслух', { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (
          CSS as unknown as { highlights: Map<string, Set<Range>> }
        ).highlights.get('read-aloud')?.size,
    ),
  ).toBe(1);
  await page.getByRole('button', { name: 'Остановить', exact: true }).click();
  expect(
    await page.evaluate(() =>
      (
        CSS as unknown as { highlights: Map<string, Set<Range>> }
      ).highlights.has('read-aloud'),
    ),
  ).toBe(false);
});
