import f0 from '@fontsource/pt-serif/files/pt-serif-cyrillic-400-normal.woff2?url';
import f1 from '@fontsource/pt-serif/files/pt-serif-latin-400-normal.woff2?url';
import f2 from '@fontsource/pt-serif/files/pt-serif-cyrillic-700-normal.woff2?url';
import f3 from '@fontsource/pt-serif/files/pt-serif-latin-700-normal.woff2?url';
import f4 from '@fontsource/pt-serif/files/pt-serif-cyrillic-400-italic.woff2?url';
import f5 from '@fontsource/pt-serif/files/pt-serif-latin-400-italic.woff2?url';
import f6 from '@fontsource/pt-serif/files/pt-serif-cyrillic-700-italic.woff2?url';
import f7 from '@fontsource/pt-serif/files/pt-serif-latin-700-italic.woff2?url';
import f8 from '@fontsource/literata/files/literata-cyrillic-400-normal.woff2?url';
import f9 from '@fontsource/literata/files/literata-latin-400-normal.woff2?url';
import f10 from '@fontsource/literata/files/literata-cyrillic-700-normal.woff2?url';
import f11 from '@fontsource/literata/files/literata-latin-700-normal.woff2?url';
import f12 from '@fontsource/literata/files/literata-cyrillic-400-italic.woff2?url';
import f13 from '@fontsource/literata/files/literata-latin-400-italic.woff2?url';
import f14 from '@fontsource/literata/files/literata-cyrillic-700-italic.woff2?url';
import f15 from '@fontsource/literata/files/literata-latin-700-italic.woff2?url';
import f16 from '@fontsource/golos-text/files/golos-text-cyrillic-400-normal.woff2?url';
import f17 from '@fontsource/golos-text/files/golos-text-latin-400-normal.woff2?url';
import f18 from '@fontsource/golos-text/files/golos-text-cyrillic-700-normal.woff2?url';
import f19 from '@fontsource/golos-text/files/golos-text-latin-700-normal.woff2?url';
const faces = [
  ['PT Serif', f0, 400, 'normal', 'U+0400-052F'],
  ['PT Serif', f1, 400, 'normal', 'U+0000-00FF,U+2000-206F'],
  ['PT Serif', f2, 700, 'normal', 'U+0400-052F'],
  ['PT Serif', f3, 700, 'normal', 'U+0000-00FF,U+2000-206F'],
  ['PT Serif', f4, 400, 'italic', 'U+0400-052F'],
  ['PT Serif', f5, 400, 'italic', 'U+0000-00FF,U+2000-206F'],
  ['PT Serif', f6, 700, 'italic', 'U+0400-052F'],
  ['PT Serif', f7, 700, 'italic', 'U+0000-00FF,U+2000-206F'],
  ['Literata', f8, 400, 'normal', 'U+0400-052F'],
  ['Literata', f9, 400, 'normal', 'U+0000-00FF,U+2000-206F'],
  ['Literata', f10, 700, 'normal', 'U+0400-052F'],
  ['Literata', f11, 700, 'normal', 'U+0000-00FF,U+2000-206F'],
  ['Literata', f12, 400, 'italic', 'U+0400-052F'],
  ['Literata', f13, 400, 'italic', 'U+0000-00FF,U+2000-206F'],
  ['Literata', f14, 700, 'italic', 'U+0400-052F'],
  ['Literata', f15, 700, 'italic', 'U+0000-00FF,U+2000-206F'],
  ['Golos Text', f16, 400, 'normal', 'U+0400-052F'],
  ['Golos Text', f17, 400, 'normal', 'U+0000-00FF,U+2000-206F'],
  ['Golos Text', f18, 700, 'normal', 'U+0400-052F'],
  ['Golos Text', f19, 700, 'normal', 'U+0000-00FF,U+2000-206F'],
] as const;
export const readerFontCSS = faces
  .map(
    ([name, url, weight, style, range]) =>
      `@font-face{font-family:"${name}";src:url("${new URL(url, location.href).href}");font-weight:${weight};font-style:${style};font-display:swap;unicode-range:${range};}`,
  )
  .join('');
