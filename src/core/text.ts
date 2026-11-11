export const normalize = (text: string) =>
  text.normalize('NFC').replace(/\s+/gu, ' ').trim();
export const words = (text: string) =>
  text.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
export async function hash(text: string) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export function paragraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map(normalize)
    .filter(Boolean);
}
export function decodeText(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1251').decode(bytes);
  }
}
export function splitTxt(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const result: { title: string; paragraphs: string[] }[] = [];
  let title = 'Начало',
    buffer: string[] = [];
  const flush = () => {
    const ps = paragraphs(buffer.join('\n'));
    if (ps.length) result.push({ title, paragraphs: ps });
    buffer = [];
  };
  for (const line of lines) {
    if (
      /^\s*(?:глава|часть|chapter|part)\s+(?:\d+|[ivxlcdm]+)(?:\s|[.:—-]|$)/iu.test(
        line,
      )
    ) {
      flush();
      title = normalize(line);
    }
    buffer.push(line);
  }
  flush();
  return result;
}
export function chunkParagraphs(ps: string[], targetWords = 1500) {
  const chunks: { start: number; end: number; wordCount: number }[] = [];
  let start = 0,
    count = 0;
  ps.forEach((p, i) => {
    count += words(p);
    if (count >= targetWords || i === ps.length - 1) {
      chunks.push({ start, end: i, wordCount: count });
      start = i + 1;
      count = 0;
    }
  });
  return chunks;
}
// Used both in the worker's XML DOM and the rendered document: nested blocks count once.
export function textBlocks(root: ParentNode): Element[] {
  const selector = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,subtitle,v';
  return Array.from(root.querySelectorAll(selector)).filter(
    (el) => !el.querySelector(selector) && normalize(el.textContent ?? ''),
  );
}
