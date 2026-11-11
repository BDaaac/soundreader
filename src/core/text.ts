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
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blank = lines.filter((line) => !line.trim()).length;
  return normalized
    .split(blank < lines.length / 5 ? /\n/ : /\n\s*\n/)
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
  let heading = false;
  const flush = () => {
    const ps = paragraphs(buffer.join('\n'));
    if (heading) ps.unshift(title);
    if (ps.length) result.push({ title, paragraphs: ps });
    buffer = [];
  };
  for (const line of lines) {
    if (
      line.trim().length <= 100 &&
      /^\s*(?:глава|часть|chapter|part)\s+(?:\d+|[ivxlcdm]+|первая|вторая|третья|четвёртая|пятая|шестая|седьмая|восьмая|девятая|десятая)(?:\s|[.:—-]|$)/iu.test(
        line,
      )
    ) {
      flush();
      title = normalize(line);
      heading = true;
      continue;
    }
    buffer.push(line);
  }
  flush();
  return result;
}
// Used both in the worker's XML DOM and the rendered document: nested blocks count once.
export function textBlocks(root: ParentNode): Element[] {
  const selector = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,subtitle,v';
  return Array.from(root.querySelectorAll(selector)).filter(
    (el) => !el.querySelector(selector) && normalize(el.textContent ?? ''),
  );
}
