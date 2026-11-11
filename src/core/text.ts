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
type TxtLayout = 'wrapped' | 'lines' | 'mixed';
function blockLayout(lines: string[]): TxtLayout {
  if (lines.length < 2) return 'mixed';
  const terminal =
    lines.filter((line) => /[.!?…][»"')\]]*$/.test(line.trim())).length /
    lines.length;
  const marked =
    lines.filter((line) => /^(?:[ \t]+\S|[—–-]\s)/.test(line)).length /
    lines.length;
  if (terminal >= 0.6 || marked >= 0.6) return 'lines';
  // Wrapped prose has a stable column width; the last line may be short.
  const lengths = lines
    .slice(0, -1)
    .map((line) => line.trim().length)
    .sort((a, b) => a - b);
  const median = lengths[Math.floor(lengths.length / 2)];
  const regular =
    lengths.filter((n) => n >= median * 0.75 && n <= median * 1.25).length /
    lengths.length;
  if ((median < 40 && lines.length >= 3) || regular < 0.75) return 'lines';
  return median >= 40 && regular >= 0.75 && terminal < 0.5
    ? 'wrapped'
    : 'mixed';
}
export function detectTxtLayout(text: string): TxtLayout {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blankRatio =
    lines.filter((line) => !line.trim()).length / Math.max(1, lines.length);
  const votes = text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map((block) =>
      blockLayout(block.split('\n').filter((line) => line.trim())),
    );
  if (votes.includes('wrapped') && votes.includes('lines')) return 'mixed';
  if (votes.includes('lines')) return 'lines';
  if (votes.includes('wrapped')) return 'wrapped';
  return blankRatio < 0.2 ? 'lines' : 'mixed';
}
export function paragraphs(
  text: string,
  layout = detectTxtLayout(text),
): string[] {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/);
  return blocks.flatMap((block) => {
    const lines = block.split('\n').filter((line) => line.trim());
    const local = blockLayout(lines);
    const split =
      local === 'lines' || (local === 'mixed' && layout !== 'wrapped');
    return (split ? lines : [lines.join(' ')]).map(normalize).filter(Boolean);
  });
}
export function decodeText(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1251').decode(bytes);
  }
}
export function splitTxt(text: string) {
  const layout = detectTxtLayout(text);
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const result: { title: string; paragraphs: string[] }[] = [];
  let title = 'Начало',
    buffer: string[] = [];
  let heading = false;
  const flush = () => {
    const ps = paragraphs(buffer.join('\n'), layout);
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
