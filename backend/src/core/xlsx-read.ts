import { inflateRawSync } from 'node:zlib';

// A minimal, bounded XLSX reader: the cells of the FIRST sheet as text. For untrusted uploads, so every limit is checked and
// nothing is evaluated: a formula cell comes back as "=..." and is reported in `formulas`, so that an importer can tell it from TEXT that
// starts with "=" and refuse it.

export class XlsxReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxReadError';
  }
}

export interface XlsxLimits {
  /** rows with any content, the header included */
  maxRows: number;
  maxColumns: number;
  /** of one unpacked part (a zip bomb stops here) */
  maxPartBytes: number;
}

const bad = (message = 'This is not a readable .xlsx file'): never => {
  throw new XlsxReadError(message);
};

/** The central directory: name -> where the entry's local header starts, its method and packed size. */
function entries(b: Buffer): Map<string, { offset: number; method: number; size: number }> {
  const from = Math.max(0, b.length - 65_557);
  let end = -1;
  for (let i = b.length - 22; i >= from; i--)
    if (b.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) bad();
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16);
  const out = new Map<string, { offset: number; method: number; size: number }>();
  for (let i = 0; i < count && i < 2000; i++) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) bad();
    const nameLength = b.readUInt16LE(at + 28);
    out.set(b.toString('utf8', at + 46, at + 46 + nameLength), {
      method: b.readUInt16LE(at + 10),
      size: b.readUInt32LE(at + 20),
      offset: b.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

function part(
  b: Buffer,
  e: { offset: number; method: number; size: number },
  maxBytes: number,
): string {
  if (e.offset + 30 > b.length || b.readUInt32LE(e.offset) !== 0x04034b50) bad();
  const start = e.offset + 30 + b.readUInt16LE(e.offset + 26) + b.readUInt16LE(e.offset + 28);
  const packed = b.subarray(start, start + e.size);
  if (packed.length !== e.size) bad();
  if (e.method === 0) {
    if (packed.length > maxBytes) bad('The sheet is too large');
    return packed.toString('utf8');
  }
  if (e.method !== 8) bad();
  try {
    return inflateRawSync(packed, { maxOutputLength: maxBytes }).toString('utf8');
  } catch (err) {
    return bad(
      (err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE'
        ? 'The sheet is too large'
        : undefined,
    );
  }
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string): string =>
  s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g, (whole, name: string) => {
    if (name[0] !== '#') return NAMED[name] ?? whole;
    const code = name[1] === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Every `<tag ...>body</tag>` or `<tag .../>`, in order, found by index scanning (linear, whatever the input). */
function* elements(xml: string, tag: string): Generator<{ attributes: string; body: string }> {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let at = 0;
  for (;;) {
    const start = xml.indexOf(open, at);
    if (start < 0) return;
    const next = xml[start + open.length];
    if (next !== ' ' && next !== '>' && next !== '/' && next !== '\n' && next !== '\r') {
      at = start + open.length;
      continue;
    }
    const gt = xml.indexOf('>', start);
    if (gt < 0) return;
    if (xml[gt - 1] === '/') {
      yield { attributes: xml.slice(start + open.length, gt - 1), body: '' };
      at = gt + 1;
      continue;
    }
    const end = xml.indexOf(close, gt);
    if (end < 0) return;
    yield { attributes: xml.slice(start + open.length, gt), body: xml.slice(gt + 1, end) };
    at = end + close.length;
  }
}

const attribute = (attributes: string, name: string): string =>
  new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
const textOf = (body: string): string => {
  let out = '';
  // phonetic hints (<rPh>) repeat the text in another script: not part of the value
  const plain = body.includes('<rPh') ? body.replace(/<rPh[\s\S]*?<\/rPh>/g, '') : body;
  for (const t of elements(plain, 't')) out += unescapeXml(t.body);
  return out;
};

const columnIndex = (ref: string): number => {
  let n = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0) - 64;
    if (code < 1 || code > 26) break;
    n = n * 26 + code;
    if (n > 16_384) return 16_384;
  }
  return n - 1;
};

export function readXlsx(
  file: Buffer,
  limits: XlsxLimits,
  /** filled with, per row of the answer, the columns that hold a formula */
  formulas?: Map<number, Set<number>>,
): string[][] {
  if (file.length < 22 || file.readUInt32LE(0) !== 0x04034b50) bad();
  const parts = entries(file);
  const sheetName = parts.has('xl/worksheets/sheet1.xml')
    ? 'xl/worksheets/sheet1.xml'
    : [...parts.keys()].filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort()[0];
  const sheetEntry = sheetName ? parts.get(sheetName) : undefined;
  if (!sheetEntry) return bad();
  const read = (e: { offset: number; method: number; size: number }) =>
    part(file, e, limits.maxPartBytes).replace(/<(\/?)x:/g, '<$1');
  const sharedEntry = parts.get('xl/sharedStrings.xml');
  const shared: string[] = [];
  if (sharedEntry) for (const si of elements(read(sharedEntry), 'si')) shared.push(textOf(si.body));

  const rows: string[][] = [];
  for (const row of elements(read(sheetEntry), 'row')) {
    const cells: string[] = [];
    const formulaCells = new Set<number>();
    let next = 0;
    for (const c of elements(row.body, 'c')) {
      const ref = attribute(c.attributes, 'r');
      const column = ref ? columnIndex(ref) : next;
      next = column + 1;
      const type = attribute(c.attributes, 't');
      const formula = elements(c.body, 'f').next().value;
      const v = elements(c.body, 'v').next().value;
      let value = '';
      if (formula) {
        value = `=${unescapeXml(formula.body)}`;
        formulaCells.add(column);
      } else if (type === 'inlineStr') value = textOf(c.body);
      else if (v) {
        if (type === 's') value = shared[Number(v.body)] ?? bad();
        else if (type === 'b') value = v.body === '1' ? 'true' : 'false';
        else value = unescapeXml(v.body);
      }
      if (value === '') continue;
      if (column < 0 || column >= limits.maxColumns) bad('The sheet has too many columns');
      while (cells.length < column) cells.push('');
      cells[column] = value;
    }
    if (cells.length === 0) continue;
    if (rows.length >= limits.maxRows) bad('The sheet has too many rows');
    if (formulaCells.size > 0) formulas?.set(rows.length, formulaCells);
    rows.push(cells);
  }
  return rows;
}
