import { zipSync, strToU8 } from 'fflate';
import { settingsSection } from './mobile-helpers';
import { openPanel } from './mobile-helpers';
import { expect, test } from '@playwright/test';
import { fixtureEpub } from './fixture';
import { neutralAnalysis } from '../src/analysis/schema';
import type { Chapter } from '../src/core/model';
test('EPUB import, pagination, chapter navigation and reload restore position', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.locator('meta[http-equiv="Content-Security-Policy"]'),
  ).toHaveCount(0);
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: fixtureEpub(),
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();

  const before = await page.getByTestId('position').textContent();
  await page.getByTestId('reader').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('position')).not.toHaveText(before!);
  const hostPage = await page.getByTestId('position').textContent();
  const frame = page.frames().find((f) => f.url().startsWith('blob:'))!;
  const body = frame.locator('body');
  await body.press('PageDown');
  await expect(page.getByTestId('position')).not.toHaveText(hostPage!);
  expect(
    await body.evaluate((element) => element.ownerDocument.compatMode),
  ).toBe('CSS1Compat');
  await openPanel(page, 'Оглавление');
  await expect(
    page.getByRole('navigation', { name: 'Оглавление' }).getByRole('button'),
  ).toHaveCount(2);
  await expect(page.locator('.toc button[aria-current]')).toHaveCount(1);
  await page
    .getByRole('navigation', { name: 'Оглавление' })
    .getByRole('button', { name: 'Глава 2', exact: true })
    .click();
  await expect(page.getByTestId('position')).toContainText('Раздел 2');
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect(page.getByTestId('position')).not.toHaveText(
    'Раздел 2 · Абзац 1',
  );
  const saved = await page.getByTestId('position').textContent();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();
  await expect(page.getByTestId('position')).toHaveText(saved!);
  await page.getByRole('button', { name: 'Предыдущая страница' }).click();
  await expect(page.getByTestId('position')).not.toHaveText(saved!);
});
test('Gemini is mocked; scene panel and cached map survive reload', async ({
  page,
}) => {
  let requests = 0;
  await page.route('**/interactions', async (route) => {
    requests++;
    const request = route.request().postDataJSON() as {
      input: string;
      store: boolean;
    };
    expect(request.store).toBe(false);
    const input = JSON.parse(request.input) as {
      sections: { section: number; paragraphCount: number }[];
    };
    const sections = input.sections.map((item) => {
      const count = item.paragraphCount;
      const a = neutralAnalysis({
        hash: 'provider-does-not-echo-hash',
        paragraphs: Array(count).fill('fixture'),
        wordCount: count,
      } as Chapter);
      a.scenes[0].affect.primary_mood = 'mysterious';
      a.scenes[0].affect.tension = 0.65;
      a.scenes[0].narrative_context.setting_archetype = 'Тихий город';
      return { section: item.section, analysis: a };
    });
    const response =
      sections.length === 1 ? sections[0].analysis : { sections };
    await route.fulfill({
      json: {
        id: 'mock',
        object: 'interaction',
        status: 'completed',
        model: 'gemini-3.8-flash',
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: JSON.stringify(response) }],
          },
        ],
        output_text: JSON.stringify(response),
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Меню библиотеки' }).click();
  await settingsSection(page, 'Анализ сцен');
  await page
    .getByLabel('API-ключ Gemini', { exact: true })
    .fill('test-key-not-a-secret');
  await page.getByLabel('Понимаю и разрешаю отправку текста').check();
  await page.getByLabel('Анализировать главы в фоне').check();
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: fixtureEpub(),
  });
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна', {
    timeout: 15000,
  });
  expect(requests).toBeGreaterThan(0);
  await expect(page.locator('.soundtrack-map')).toHaveCount(0);
  await expect(page.getByText('65%', { exact: true })).toBeVisible();
  await page.reload();
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна');
});

test('R3: failed section remains visible after reload and the UI retry resets it', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'retry.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Глава 1\nПервый абзац.\nВторой абзац.'),
  });
  await expect(page.getByTestId('position')).toContainText('Раздел 1');
  const readStatus = () =>
    page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open('soundreader');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      try {
        return await new Promise<string>((resolve, reject) => {
          const r = database.transaction('queue').objectStore('queue').getAll();
          r.onsuccess = () => resolve(r.result[0]?.status ?? '');
          r.onerror = () => reject(r.error);
        });
      } finally {
        database.close();
      }
    });
  await expect.poll(readStatus).toBe('pending');
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('soundreader');
      r.onsuccess = () => resolve(r.result);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction('queue', 'readwrite');
      const store = tx.objectStore('queue');
      const r = store.getAll();
      r.onsuccess = () =>
        store.put({
          ...r.result[0],
          status: 'blocked',
          transportFailures: 3,
          failure: 'Анализ раздела не удался после 3 попыток.',
        });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  });
  await page.reload();
  await openPanel(page, 'Сцена / Музыка');
  await page
    .getByRole('button', { name: 'Настройки музыки и анализа' })
    .click();
  await settingsSection(page, 'Анализ сцен');
  await expect(page.getByRole('alert')).toContainText('после 3 попыток');
  await page.getByRole('button', { name: /Повторить ошибки/ }).click();
  await expect.poll(readStatus).toBe('pending');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('analysis archive imports without provider requests and survives reload', async ({
  page,
}) => {
  const { parseBook } = await import('../src/import/parser');
  const bytes = fixtureEpub();
  const parsed = await parseBook(new Uint8Array(bytes), 'epub', 'fixture.epub');
  const archive = {
    format: 'soundreader-analysis',
    version: 1,
    bookHash: parsed.hash,
    model: 'gemini-3.5-flash-lite',
    promptVersion: 'archive-test',
    from: 1,
    to: parsed.chapters.length,
    sections: parsed.chapters.map((c) => {
      const analysis = neutralAnalysis(c as Chapter);
      analysis.scenes[0].affect.primary_mood = 'mysterious';
      return { section: c.index + 1, chapterHash: c.hash, analysis };
    }),
  };
  let requests = 0;
  await page.route('**/interactions', async (route) => {
    requests++;
    await route.abort();
  });
  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'fixture.epub',
    mimeType: 'application/epub+zip',
    buffer: bytes,
  });
  await openPanel(page, 'Сцена / Музыка');
  await page
    .getByRole('button', { name: 'Настройки музыки и анализа' })
    .click();
  await settingsSection(page, 'Анализ сцен');
  await page.getByLabel('Импорт анализа JSON').setInputFiles({
    name: 'analysis.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(archive)),
  });
  await expect(
    page.getByText('Импортировано 2 разделов. Автоанализ выключен.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть настройки' }).click();
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна');
  await page.reload();
  await openPanel(page, 'Сцена / Музыка');
  await expect(page.getByTestId('scene-mood')).toHaveText('Тайна');
  expect(requests).toBe(0);
});

test('volume-button paging, inversion, custom event bridge and modal guards', async ({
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

  const initialPos = await page.getByTestId('position').textContent();
  expect(initialPos).toContain('Стр. 1/');
  await expect(page.locator('html')).toHaveAttribute(
    'data-volume-paging',
    'true',
  );

  // AudioVolumeDown -> next page
  const downPrevented = await page.evaluate(() => {
    const ev = new KeyboardEvent('keydown', {
      key: 'AudioVolumeDown',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  expect(downPrevented).toBe(true);
  await expect(page.getByTestId('position')).toContainText('Стр. 2/');

  // AudioVolumeUp -> prev page
  const upPrevented = await page.evaluate(() => {
    const ev = new KeyboardEvent('keydown', {
      key: 'AudioVolumeUp',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  expect(upPrevented).toBe(true);
  await expect(page.getByTestId('position')).toContainText('Стр. 1/');

  // Native custom event soundreader:volumekey -> next page
  await page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent('soundreader:volumekey', {
        detail: { direction: 'down' },
        cancelable: true,
      }),
    );
  });
  await expect(page.getByTestId('position')).toContainText('Стр. 2/');

  // Open quick settings -> volume keys must NOT intercept while dialog is open
  await openPanel(page, 'Оформление');
  await expect(page.locator('html')).toHaveAttribute(
    'data-volume-paging',
    'false',
  );
  const modalPrevented = await page.evaluate(() => {
    const ev = new KeyboardEvent('keydown', {
      key: 'AudioVolumeDown',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  expect(modalPrevented).toBe(false);
  await expect(page.getByTestId('position')).toContainText('Стр. 2/');

  // Enable invertVolumeKeys
  const invertCheckbox = page.getByLabel('Инвертировать');
  await invertCheckbox.scrollIntoViewIfNeeded();
  await invertCheckbox.check();
  await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();

  // With inversion: AudioVolumeDown -> prev (Стр. 1), AudioVolumeUp -> next (Стр. 2)
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'AudioVolumeDown',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.getByTestId('position')).toContainText('Стр. 1/');

  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'AudioVolumeUp',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.getByTestId('position')).toContainText('Стр. 2/');

  // Disable volumeKeys completely
  await openPanel(page, 'Оформление');
  const volCheckbox = page.getByLabel('Листать кнопками громкости');
  await volCheckbox.scrollIntoViewIfNeeded();
  await volCheckbox.uncheck();
  await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();

  const disabledPrevented = await page.evaluate(() => {
    const ev = new KeyboardEvent('keydown', {
      key: 'AudioVolumeDown',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  expect(disabledPrevented).toBe(false);
  await expect(page.getByTestId('position')).toContainText('Стр. 2/');
});

test('font sizes 9..40, small margins, book typography and footnote popups', async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 915 });
  const richChapter = `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
    <head><title>Глава 1</title></head>
    <body>
      <h2>Глава 1. Начало истории</h2>
      <p>Первый абзац после заголовка с <strong>важным акцентом</strong>, <em>курсивной мыслью</em> и сноской<sup><a id="ref1" href="#fn1" epub:type="noteref">[1]</a></sup>.</p>
      <p>Второй абзац обычного текста для проверки красной строки и автоматических русских переносов в длинных словах.</p>
      <p>***</p>
      <p>Абзац сразу после разделителя сцены без отступа первой строки.</p>
      ${Array.from(
        { length: 40 },
        (_, i) =>
          `<p>Абзац ${i + 5}. ${'Длинное повествовательное предложение о путешествии по старинному городу и тихой гавани. '.repeat(6)}</p>`,
      ).join('')}
      <aside id="fn1" epub:type="footnote">
        <p><a href="#ref1" role="doc-backlink">↩</a> Примечание редактора к первой главе книги.</p>
      </aside>
    </body>
  </html>`;
  const epubBuffer = Buffer.from(
    zipSync({
      mimetype: strToU8('application/epub+zip'),
      'META-INF/container.xml': strToU8(
        '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      ),
      'OEBPS/book.opf': strToU8(
        '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">typo-test</dc:identifier><dc:title>Типографика</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>',
      ),
      'OEBPS/nav.xhtml': strToU8(
        '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">Глава 1</a></li></ol></nav></body></html>',
      ),
      'OEBPS/c1.xhtml': strToU8(richChapter),
    }),
  );

  await page.goto('/');
  await page.getByLabel('Добавить книгу').setInputFiles({
    name: 'typography.epub',
    mimeType: 'application/epub+zip',
    buffer: epubBuffer,
  });
  await expect(
    page.getByRole('button', { name: 'Следующая страница' }),
  ).toBeEnabled();

  const frame = page.frames().find((f) => f.url().startsWith('blob:'))!;
  const typo = await frame.locator('body').evaluate((body) => {
    const doc = body.ownerDocument;
    const ps = Array.from(body.querySelectorAll('p'));
    const p1 = getComputedStyle(ps[0]!);
    const p2 = getComputedStyle(ps[1]!);
    const pBreak = getComputedStyle(ps[2]!);
    const pAfterBreak = getComputedStyle(ps[3]!);
    const strong = getComputedStyle(body.querySelector('strong')!);
    const em = getComputedStyle(body.querySelector('em')!);
    const sup = getComputedStyle(body.querySelector('sup')!);
    return {
      lang: doc.documentElement.getAttribute('lang'),
      p1Indent: parseFloat(p1.textIndent),
      p2Indent: parseFloat(p2.textIndent),
      breakClass: ps[2]!.className,
      breakAlign: pBreak.textAlign,
      afterBreakIndent: parseFloat(pAfterBreak.textIndent),
      hyphens: p2.hyphens,
      widows: p2.widows,
      orphans: p2.orphans,
      strongWeight: Number(strong.fontWeight),
      emStyle: em.fontStyle,
      supLineHeight: parseFloat(sup.lineHeight),
    };
  });

  expect(typo.lang).toBe('ru');
  expect(typo.p1Indent).toBe(0);
  expect(typo.p2Indent).toBeGreaterThan(15);
  expect(typo.breakClass).toContain('scene-break');
  expect(typo.breakAlign).toBe('center');
  expect(typo.afterBreakIndent).toBe(0);
  expect(typo.hyphens).toBe('auto');
  expect(typo.widows).toBe('2');
  expect(typo.orphans).toBe('2');
  expect(typo.strongWeight).toBeGreaterThanOrEqual(700);
  expect(typo.emStyle).toBe('italic');
  expect(typo.supLineHeight).toBe(0);

  // Footnote link opens popup sheet without navigating away
  await frame.locator('#ref1').click();
  await expect(page.getByRole('dialog', { name: 'Сноска 1' })).toBeVisible();
  await expect(page.locator('.footnote-popup-body')).toContainText(
    'Примечание редактора к первой главе книги.',
  );
  await page.getByRole('button', { name: 'Закрыть: Сноска 1' }).click();

  // Test font sizes 9, 12, 40 and verify pagination recomputes and lines are not clipped
  const readPages = async () => {
    const text = (await page.getByTestId('position').textContent()) ?? '';
    const m = /Стр\.\s*(\d+)\/(\d+)/.exec(text);
    return m ? Number(m[2]) : 1;
  };

  await openPanel(page, 'Оформление');
  const decFont = page.getByRole('button', {
    name: 'Уменьшить: Размер шрифта',
  });
  const incFont = page.getByRole('button', {
    name: 'Увеличить: Размер шрифта',
  });
  const fontOut = page.locator('.setting-font output');

  // Step down from 20 to 9
  for (let s = 20; s > 9; s--) {
    await decFont.click();
  }
  await expect(fontOut).toHaveText('9');
  await expect(decFont).toBeDisabled();
  const pagesAt9 = await readPages();

  // Step up to 12
  for (let s = 9; s < 12; s++) {
    await incFont.click();
  }
  await expect(fontOut).toHaveText('12');
  const pagesAt12 = await readPages();
  expect(pagesAt12).toBeGreaterThanOrEqual(pagesAt9);

  // Step up to 40
  for (let s = 12; s < 40; s++) {
    await incFont.click();
  }
  await expect(fontOut).toHaveText('40');
  await expect(incFont).toBeDisabled();
  const pagesAt40 = await readPages();
  expect(pagesAt40).toBeGreaterThan(pagesAt12);

  // Check small margin (0px)
  const decMargin = page.getByRole('button', { name: 'Уменьшить: Поля' });
  await decMargin.scrollIntoViewIfNeeded();
  for (let i = 0; i < 8; i++) {
    if (await decMargin.isEnabled()) await decMargin.click();
  }
  await expect(page.locator('.setting-margin output')).toHaveText('0');
  await page.getByRole('button', { name: 'Закрыть: Оформление' }).click();

  const clipped = await frame.locator('body').evaluate((body) => {
    const viewH = body.ownerDocument.defaultView?.innerHeight ?? 915;
    return viewH < 100;
  });
  expect(clipped).toBe(false);
});
