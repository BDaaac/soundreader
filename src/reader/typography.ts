/**
 * Book typography engine and stylesheet builder for SoundReader.
 *
 * Portions adapted from foliate-js (https://github.com/johnfactotum/foliate-js):
 * - paginator.js / reader.js two-stage [beforeStyle, afterStyle] stylesheet layering
 * - fb2.js epigraph, poem, stanza, and image layout rules
 * - footnotes.js epub:type / DPUB-ARIA role footnote reference detection
 * Copyright (c) 2023 John Factotum. Licensed under the MIT License (see THIRD_PARTY_NOTICES.md).
 *
 * Numeric typographic defaults (widows/orphans = 2, first-line indent = 1.25em,
 * Russian hyphenation limits 6 3 2, non-inflating superscript line-height = 0)
 * informed by KOReader (data/epub.css) and Readest (style.ts) conventions (no code copied).
 */

import type { ReadingPreferences } from '../ui/preferences';
import type { Theme } from './ReaderView';

export function fontStack(family?: ReadingPreferences['family']): string {
  if (family === 'Golos Text') {
    return '"Golos Text", system-ui, -apple-system, sans-serif';
  }
  if (family === 'Literata') {
    return '"Literata", "PT Serif", Georgia, serif';
  }
  return '"PT Serif", "Literata", Georgia, serif';
}

export const THEME_PALETTE: Record<
  Theme,
  { bg: string; fg: string; muted: string; accent: string; selection: string }
> = {
  light: {
    bg: '#f8f9fc',
    fg: '#202839',
    muted: '#5f687a',
    accent: '#8a5229',
    selection: 'rgba(138, 82, 41, 0.2)',
  },
  sepia: {
    bg: '#f3e8d3',
    fg: '#403527',
    muted: '#6d5b45',
    accent: '#8a5229',
    selection: 'rgba(138, 82, 41, 0.22)',
  },
  dark: {
    bg: '#192131',
    fg: '#e5e9f2',
    muted: '#9aa4b8',
    accent: '#d6a067',
    selection: 'rgba(214, 160, 103, 0.25)',
  },
  black: {
    bg: '#000000',
    fg: '#eeeeee',
    muted: '#969696',
    accent: '#d6a067',
    selection: 'rgba(214, 160, 103, 0.25)',
  },
};

const SCENE_BREAK_RE =
  /^(?:[*•·—–\-~✦✧❖§.…]+\s*){2,15}$|^(?:\*\s*\*\s*\*|\.\s*\.\s*\.|…|\*✦\*|✦|❖)$/;

export function isSceneBreakText(raw: string): boolean {
  const text = raw.replace(/\u00a0/g, ' ').trim();
  if (!text || text.length > 32) return false;
  // Must not contain any letters or digits
  if (/[\p{L}\p{N}]/u.test(text)) return false;
  return SCENE_BREAK_RE.test(text);
}

/**
 * Resolves the effective language tag for an EPUB/FB2 document so that
 * Chrome Android's hyphenation engine (`hyphens: auto`) loads the right
 * dictionary (defaulting to `'ru'` when missing or when Cyrillic text is present).
 */
export function resolveDocumentLanguage(
  doc: Document,
  bookLanguage?: string,
): string {
  const htmlLang =
    doc.documentElement?.getAttribute('lang')?.trim() ||
    doc.documentElement?.getAttribute('xml:lang')?.trim() ||
    doc.body?.getAttribute('lang')?.trim() ||
    '';
  const metaLang = (bookLanguage ?? '').trim();
  const candidate = (htmlLang || metaLang).toLowerCase();

  const sample = (doc.body?.textContent ?? '').slice(0, 1500);
  const hasCyrillic = /[А-Яа-яЁё]/.test(sample);

  if (!candidate || candidate === 'und' || candidate === 'unknown') {
    return 'ru';
  }
  // Many converted Russian EPUBs carry a default 'en' tag in metadata despite Russian text
  if (hasCyrillic && candidate.startsWith('en')) {
    return 'ru';
  }
  return htmlLang || metaLang || 'ru';
}

/**
 * Prepares an EPUB/FB2 iframe document in-place without adding or removing
 * block elements (preserving paragraph indices for OST, CFI, and TTS).
 */
export function prepareDocumentTypography(
  doc: Document,
  bookLanguage?: string,
): string {
  const lang = resolveDocumentLanguage(doc, bookLanguage);
  if (doc.documentElement) {
    doc.documentElement.setAttribute('lang', lang);
    doc.documentElement.setAttribute('xml:lang', lang);
  }
  if (doc.body) {
    doc.body.setAttribute('lang', lang);
  }

  // Normalize legacy publisher page-break-* rules inside inline <style> tags
  for (const s of Array.from(doc.querySelectorAll('style'))) {
    if (s.textContent) {
      s.textContent = s.textContent
        .replace(/page-break-(after|before)\s*:\s*always/gi, 'break-$1: column')
        .replace(/page-break-inside\s*:\s*avoid/gi, 'break-inside: avoid');
    }
  }

  if (doc.body) {
    const paragraphs = Array.from(doc.body.querySelectorAll('p'));
    for (const p of paragraphs) {
      const hasMedia = Boolean(p.querySelector('img, svg, video, canvas'));
      const text = (p.textContent ?? '').replace(/\u00a0/g, ' ').trim();
      if (hasMedia && !text) {
        p.classList.add('image-block');
      } else if (!hasMedia && isSceneBreakText(text)) {
        p.classList.add('scene-break');
      }
    }
  }

  return lang;
}

/**
 * Returns `[beforeCSS, afterCSS]` for `foliate-paginator`'s two-slot `setStyles`.
 * - `beforeCSS` is injected before publisher stylesheets to provide sane book defaults.
 * - `afterCSS` is injected after publisher stylesheets to apply user preferences
 *   (font family, size, theme colors, line height, alignment, hyphenation) while
 *   preserving publisher heading hierarchy, bold/italic emphasis, epigraphs, and superscripts.
 */
export function buildReaderStyles(
  fontSize: number,
  theme: Theme,
  prefs?: ReadingPreferences,
): [string, string] {
  const c = THEME_PALETTE[theme] ?? THEME_PALETTE.sepia;
  const family = fontStack(prefs?.family);
  const lineHeight = prefs?.lineHeight ?? 1.5;
  const align = prefs?.align ?? 'justify';
  const weight = prefs?.weight ?? 400;
  const hyphenate = prefs?.hyphenate ?? true;
  const letterSpacing = prefs?.letterSpacing ?? 0;
  const letterSpacingCss =
    letterSpacing !== 0 ? `${letterSpacing.toFixed(3)}em` : 'normal';

  const beforeCSS = `
    @namespace epub "http://www.idpf.org/2007/ops";

    html {
      box-sizing: border-box;
      -webkit-text-size-adjust: 100%;
    }
    *, *::before, *::after {
      box-sizing: inherit;
    }
    body {
      margin: 0;
      padding: 0;
      overflow-wrap: break-word;
      word-wrap: break-word;
    }

    /* Paragraph defaults (KOReader / foliate-js conventions) */
    p {
      margin: 0;
      text-indent: 1.25em;
      widows: 2;
      orphans: 2;
    }
    li, dd, blockquote {
      widows: 2;
      orphans: 2;
    }

    /* Suppress first-line indent after headings, breaks, figures, and at block starts */
    h1 + p, h2 + p, h3 + p, h4 + p, h5 + p, h6 + p,
    hr + p, figure + p, blockquote + p, pre + p, table + p,
    p.scene-break + p, p.image-block + p, p.chapter-heading + p,
    .epigraph + p, .poem + p, .cite + p, .subtitle + p,
    header + p,
    section > p:first-child, article > p:first-child,
    blockquote > p:first-child, aside > p:first-child {
      text-indent: 0;
    }

    /* Heading hierarchy — preserve relative scale and prevent orphan headings at column bottom */
    h1, h2, h3, h4, h5, h6 {
      font-weight: 700;
      line-height: 1.25;
      text-indent: 0;
      text-align: center;
      margin: 0.9em 0 0.55em;
      hyphens: none;
      -webkit-hyphens: none;
      break-inside: avoid;
      page-break-inside: avoid;
      break-after: avoid-column;
      page-break-after: avoid;
    }
    h4, h5, h6 {
      text-align: left;
    }
    h1 { font-size: 1.42em; }
    h2 { font-size: 1.26em; }
    h3 { font-size: 1.12em; }
    h4, h5, h6 { font-size: 1.02em; }

    /* Epigraphs, poems, stanzas, blockquotes (adapted from foliate-js/fb2.js, MIT) */
    blockquote, .epigraph, [epub|type~="epigraph"], .cite {
      margin: 0.75em 0 0.85em 1.5em;
      font-style: italic;
    }
    .epigraph, [epub|type~="epigraph"] {
      margin-inline-start: 20%;
      text-align: right;
    }
    .poem, .stanza, [epub|type~="z3998:poem"], [epub|type~="z3998:verse"] {
      margin: 0.6em 0 0.6em 1.25em;
      hyphens: none;
      -webkit-hyphens: none;
    }
    .stanza + .stanza {
      margin-top: 0.75em;
    }
    .text-author {
      text-align: right;
      font-style: normal;
      margin-top: 0.25em;
    }
    .subtitle {
      text-align: center;
      font-weight: 600;
      text-indent: 0;
      margin: 0.75em 0;
      break-inside: avoid;
      break-after: avoid-column;
    }

    /* Inline emphasis & non-inflating superscript footnotes */
    strong, b { font-weight: 700; }
    em, i { font-style: italic; }
    sup, sub {
      font-size: 0.72em;
      line-height: 0;
      position: relative;
      vertical-align: baseline;
    }
    sup { top: -0.45em; }
    sub { bottom: -0.2em; }

    hr {
      border: 0;
      border-top: 1px solid currentColor;
      opacity: 0.25;
      width: 38%;
      margin: 1em auto;
      break-inside: avoid;
      break-after: avoid-column;
    }

    figure {
      margin: 0.6em auto;
      text-align: center;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    pre, code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.9em;
      hyphens: none;
      -webkit-hyphens: none;
    }
    pre {
      white-space: pre-wrap;
      margin: 0.6em 0;
      break-inside: avoid;
    }
    table {
      border-collapse: collapse;
      max-width: 100%;
      margin: 0.6em 0;
      break-inside: avoid;
    }
    th, td {
      padding: 0.25em 0.45em;
      border: 1px solid rgba(128, 128, 128, 0.35);
    }
  `;

  const afterCSS = `
    @namespace epub "http://www.idpf.org/2007/ops";

    :root, html, body {
      background: ${c.bg} !important;
      color: ${c.fg} !important;
      font-family: ${family} !important;
      font-size: ${fontSize}px !important;
      line-height: ${lineHeight} !important;
      font-weight: ${weight};
      letter-spacing: ${letterSpacingCss};
      text-rendering: optimizeLegibility;
      font-kerning: normal;
      font-variant-ligatures: common-ligatures contextual;
      -webkit-font-smoothing: antialiased;
    }

    ::selection {
      background: ${c.selection};
    }

    p, li, dd, dt, blockquote {
      color: inherit !important;
      background: transparent !important;
      font-family: ${family} !important;
      font-size: 1em !important;
      line-height: ${lineHeight} !important;
      letter-spacing: ${letterSpacingCss};
      widows: 2 !important;
      orphans: 2 !important;
    }

    p {
      text-align: ${align};
      margin-top: 0 !important;
      margin-bottom: 0 !important;
      text-indent: 1.25em;
      hyphens: ${hyphenate ? 'auto' : 'none'} !important;
      -webkit-hyphens: ${hyphenate ? 'auto' : 'none'} !important;
      hyphenate-limit-chars: 6 3 2;
      -webkit-hyphenate-limit-before: 3;
      -webkit-hyphenate-limit-after: 2;
      hyphenate-limit-lines: 2;
    }

    /* First paragraph after headings, images, and scene breaks stays unindented */
    h1 + p, h2 + p, h3 + p, h4 + p, h5 + p, h6 + p,
    hr + p, figure + p, blockquote + p, pre + p, table + p,
    p.scene-break + p, p.image-block + p, p.chapter-heading + p,
    .epigraph + p, .poem + p, .cite + p, .subtitle + p,
    header + p,
    .epigraph p, .poem p, .stanza p,
    p.scene-break, p.image-block, p.chapter-heading {
      text-indent: 0 !important;
    }

    p.scene-break {
      text-align: center !important;
      margin: 0.85em 0 !important;
      letter-spacing: 0.25em;
      color: ${c.muted} !important;
      hyphens: none !important;
      -webkit-hyphens: none !important;
      break-inside: avoid;
      break-after: avoid-column;
    }

    p.image-block {
      text-align: center !important;
      margin: 0.5em 0 !important;
      break-inside: avoid;
    }

    .epigraph p, [epub|type~="epigraph"] p {
      text-align: right !important;
    }
    .poem p, .stanza p, [epub|type~="z3998:poem"] p, [epub|type~="z3998:verse"] p {
      text-align: left !important;
      hyphens: none !important;
      -webkit-hyphens: none !important;
    }

    /* Headings keep relative scale & weight while matching user font and theme */
    h1, h2, h3, h4, h5, h6, p.chapter-heading {
      color: ${c.fg} !important;
      background: transparent !important;
      font-family: ${family} !important;
      font-weight: 700 !important;
      line-height: 1.25 !important;
      text-indent: 0 !important;
      hyphens: none !important;
      -webkit-hyphens: none !important;
      break-inside: avoid !important;
      page-break-inside: avoid !important;
      break-after: avoid-column !important;
      page-break-after: avoid !important;
    }
    h1 { font-size: 1.42em !important; }
    h2, p.chapter-heading { font-size: 1.26em !important; }
    h3 { font-size: 1.12em !important; }
    h4, h5, h6 { font-size: 1.02em !important; }

    /* Inline bold/italic and superscript footnotes must survive user overrides */
    strong, b { font-weight: 700 !important; }
    em, i { font-style: italic !important; }
    sup, sub {
      font-size: 0.72em !important;
      line-height: 0 !important;
      position: relative;
      vertical-align: baseline;
    }
    sup { top: -0.45em; }
    sub { bottom: -0.2em; }

    a {
      color: ${c.accent} !important;
      text-decoration: none;
    }
    sup a, a[epub|type~="noteref"], a[role~="doc-noteref"] {
      color: ${c.accent} !important;
      font-weight: 600;
    }

    /* Media fitting */
    img, svg, video, canvas {
      max-width: 100% !important;
      max-height: calc(100vh - 36px) !important;
      height: auto !important;
      object-fit: contain;
      break-inside: avoid;
      page-break-inside: avoid;
    }
  `;

  return [beforeCSS, afterCSS];
}

const FOOTNOTE_TYPES = new Set([
  'noteref',
  'biblioref',
  'glossref',
  ' doc-noteref',
  'doc-noteref',
  'doc-biblioref',
  'doc-glossref',
  'footnote',
  'note',
]);

/**
 * Determines whether an `<a>` element is a footnote/endnote reference.
 * Adapted from foliate-js/footnotes.js (MIT).
 */
export function isFootnoteLink(a: Element): boolean {
  const href = a.getAttribute('href') ?? a.getAttribute('xlink:href') ?? '';
  if (!href || !href.includes('#')) return false;

  const epubType =
    a.getAttribute('epub:type') ??
    a.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type') ??
    '';
  const role = a.getAttribute('role') ?? '';
  const rel = a.getAttribute('rel') ?? '';
  const cls =
    `${a.className ?? ''} ${a.parentElement?.className ?? ''}`.toLowerCase();

  for (const token of `${epubType} ${role} ${rel}`.toLowerCase().split(/\s+/)) {
    if (FOOTNOTE_TYPES.has(token)) return true;
  }
  if (/\b(footnote|noteref|fnref|note-ref|endnote)\b/.test(cls)) return true;

  // Heuristic for Russian EPUB/FB2 converters: <a> inside <sup> or containing <sup> or [1]
  if (a.closest('sup') || a.querySelector('sup')) return true;
  const label = (a.textContent ?? '').trim();
  if (/^(?:\[\d+\]|\(\d+\)|\d+|\*+)$/.test(label)) return true;

  return false;
}

/**
 * Extracts footnote text from the target element in `doc` (or by fragment id).
 */
export function extractFootnoteText(
  doc: Document,
  href: string,
  triggerText?: string,
): { title: string; text: string } | null {
  const hashIdx = href.indexOf('#');
  if (hashIdx === -1) return null;
  const rawId = decodeURIComponent(href.slice(hashIdx + 1));
  if (!rawId) return null;

  const target =
    doc.getElementById(rawId) ??
    doc.querySelector(`[name="${CSS.escape(rawId)}"]`);
  if (!target) return null;

  // If target is an empty anchor or inline label inside a block, use its block container
  let container: Element = target;
  if (
    ['A', 'SPAN', 'SUP', 'B', 'STRONG'].includes(
      target.tagName.toUpperCase(),
    ) &&
    target.parentElement
  ) {
    container = target.parentElement;
  }

  const clone = container.cloneNode(true) as Element;
  for (const backlink of Array.from(
    clone.querySelectorAll(
      '[role="doc-backlink"], [epub\\:type~="backlink"], a.backlink',
    ),
  )) {
    backlink.remove();
  }

  const text = (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const badge = (triggerText ?? '').replace(/[[\]()]/g, '').trim();
  const title = badge ? `Сноска ${badge}` : 'Сноска';
  return { title, text };
}
