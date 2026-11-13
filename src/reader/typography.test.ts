import { describe, expect, it } from 'vitest';
import { DOMParser } from 'linkedom';
import {
  buildReaderStyles,
  extractFootnoteText,
  isFootnoteLink,
  isSceneBreakText,
  prepareDocumentTypography,
  resolveDocumentLanguage,
} from './typography';
import { readingDefaults } from '../ui/preferences';

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(
    html,
    'text/html',
  ) as unknown as Document;
}

describe('typography', () => {
  it('recognizes scene-break paragraphs without matching regular text', () => {
    expect(isSceneBreakText('***')).toBe(true);
    expect(isSceneBreakText('* * *')).toBe(true);
    expect(isSceneBreakText('...')).toBe(true);
    expect(isSceneBreakText('…')).toBe(true);
    expect(isSceneBreakText('— — —')).toBe(true);
    expect(isSceneBreakText('• • •')).toBe(true);
    expect(isSceneBreakText('✦')).toBe(true);
    expect(isSceneBreakText('')).toBe(false);
    expect(isSceneBreakText('Глава 1. Начало')).toBe(false);
    expect(isSceneBreakText('Обычный абзац с точками...')).toBe(false);
  });

  it('resolves document language with ru fallback and Cyrillic detection', () => {
    const emptyDoc = parseHtml('<html><body><p>Текст главы</p></body></html>');
    expect(resolveDocumentLanguage(emptyDoc)).toBe('ru');

    const bogusEnDoc = parseHtml(
      '<html lang="en"><body><p>Русский текст книги в конвертированном EPUB.</p></body></html>',
    );
    expect(resolveDocumentLanguage(bogusEnDoc, 'en')).toBe('ru');

    const realEnDoc = parseHtml(
      '<html lang="en-US"><body><p>English text only.</p></body></html>',
    );
    expect(resolveDocumentLanguage(realEnDoc, 'en-US')).toBe('en-US');
  });

  it('prepares document typography in-place without changing paragraph count', () => {
    const doc = parseHtml(`
      <html>
        <head><style>.ch { page-break-after: always; page-break-inside: avoid; }</style></head>
        <body>
          <h2>Глава 1</h2>
          <p>Первый абзац после заголовка.</p>
          <p>...</p>
          <p>Абзац после разделителя сцены.</p>
          <p><img src="map.png" alt="" /></p>
        </body>
      </html>
    `);
    const beforeCount = doc.querySelectorAll('p').length;
    const lang = prepareDocumentTypography(doc);
    expect(lang).toBe('ru');
    expect(doc.documentElement.getAttribute('lang')).toBe('ru');
    expect(doc.documentElement.getAttribute('xml:lang')).toBe('ru');
    expect(doc.querySelectorAll('p').length).toBe(beforeCount);

    const paragraphs = Array.from(doc.querySelectorAll('p'));
    expect(paragraphs[1]?.classList.contains('scene-break')).toBe(true);
    expect(paragraphs[3]?.classList.contains('image-block')).toBe(true);
    expect(doc.querySelector('style')?.textContent).toContain(
      'break-after: column',
    );
  });

  it('builds two-stage reader stylesheets with book typography rules', () => {
    const [beforeCSS, afterCSS] = buildReaderStyles(16, 'sepia', {
      ...readingDefaults,
      font: 16,
      hyphenate: true,
      letterSpacing: 0.01,
    });
    expect(beforeCSS).toContain('widows: 2');
    expect(beforeCSS).toContain('orphans: 2');
    expect(beforeCSS).toContain('text-indent: 1.25em');
    expect(beforeCSS).toContain('h1 + p, h2 + p');
    expect(afterCSS).toContain('font-size: 16px !important');
    expect(afterCSS).toContain('hyphenate-limit-chars: 6 3 2');
    expect(afterCSS).toContain('text-rendering: optimizeLegibility');
    expect(afterCSS).toContain('font-kerning: normal');
    expect(afterCSS).toContain(
      'font-variant-ligatures: common-ligatures contextual',
    );
    expect(afterCSS).toContain('line-height: 0 !important');
  });

  it('detects footnote links and extracts clean footnote text', () => {
    const doc = parseHtml(`
      <html>
        <body>
          <p>Текст со сноской<sup><a id="ref1" href="#fn1" epub:type="noteref">[1]</a></sup>.</p>
          <aside id="fn1" epub:type="footnote">
            <p><a href="#ref1" role="doc-backlink">↩</a> Примечание переводчика к первой главе.</p>
          </aside>
        </body>
      </html>
    `);
    const link = doc.getElementById('ref1')!;
    expect(isFootnoteLink(link)).toBe(true);
    const note = extractFootnoteText(doc, '#fn1', link.textContent ?? '');
    expect(note).toEqual({
      title: 'Сноска 1',
      text: 'Примечание переводчика к первой главе.',
    });
  });
});
