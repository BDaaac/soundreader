# Third-Party Notices

This project incorporates or adapts code and assets from the following open-source projects.

---

## 1. foliate-js

- **Repository:** <https://github.com/johnfactotum/foliate-js>
- **Files used / adapted:**
  - `public/vendor/foliate-js/` (vendored submodule: `view.js`, `paginator.js`, `epub.js`, `fb2.js`, `footnotes.js`, `overlayer.js`, `comic-book.js`, `fixed-layout.js`, `text-walker.js`, `tts.js`, `search.js`, `progress.js`, `uri-template.js`, `quote-image.js`, `opds.js`, `pdf.js`)
  - `src/reader/typography.ts` and `src/reader/ReaderView.ts` (two-stage `[beforeStyle, afterStyle]` stylesheet layering pattern from `paginator.js` and `reader.js`, FB2 epigraph/poem/stanza CSS rules from `fb2.js`, and `epub:type` / `role` footnote link classification from `footnotes.js`)
- **License:** MIT License

```text
MIT License

Copyright (c) 2023 John Factotum

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 2. Typographic Parameter References (No Code Copied)

The following open-source reading projects (licensed under AGPL-3.0) were studied exclusively for typographic domain concepts and numeric conventions; **no source code was copied** from them:

- **KOReader** (<https://github.com/koreader/koreader>, `frontend/apps/reader/modules/readertypeset.lua` and `data/epub.css`):
  - Numeric conventions for widow/orphan control (`widows: 2; orphans: 2`), first-line paragraph indentation (`1.2em–1.5em`, set to `1.25em`), suppression of first-line indent immediately following headings/scene breaks/images, and non-inflating superscript (`sup`, `sub`) baseline rules (`line-height: 0`).
- **Readest** (<https://github.com/readest/readest>, `apps/readest-app/src/utils/style.ts`):
  - Concepts for preserving publisher heading hierarchy (`h1`–`h6`) and inline emphasis (`strong`, `em`, `b`, `i`) while applying user font, size, line-height, and theme overrides, plus hyphenation character limits (`hyphenate-limit-chars: 6 3 2`) and column-break protection (`break-inside: avoid`, `break-after: avoid-column`).

---

## 3. Bundled Fonts

- **Literata** (`@fontsource/literata`) — Copyright Google LLC / TypeTogether, licensed under the SIL Open Font License 1.1 (OFL-1.1).
- **PT Serif** (`@fontsource/pt-serif`) — Copyright ParaType Ltd, licensed under the SIL Open Font License 1.1 (OFL-1.1) / ParaType Free Font License.
- **Golos Text** (`@fontsource/golos-text`) — Copyright ParaType Ltd, licensed under the SIL Open Font License 1.1 (OFL-1.1).
