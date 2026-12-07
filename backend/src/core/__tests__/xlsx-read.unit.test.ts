import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { xlsxStream } from '../xlsx';
import { readXlsx, XlsxReadError } from '../xlsx-read';

const limits = { maxRows: 100, maxColumns: 20, maxPartBytes: 1024 * 1024 };

/** a ZIP as a spreadsheet program writes one: deflated entries and a central directory */
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packed = deflateRawSync(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const local = Buffer.concat([head, Buffer.from(name), packed]);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([entry, Buffer.from(name)]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const sheet = (rows: string) => `<worksheet><sheetData>${rows}</sheetData></worksheet>`;

describe('readXlsx', () => {
  it('reads back what the product writes', async () => {
    const rows = [
      ['a', 'b <&> "c"', ''],
      ['1', '', 'three'],
    ];
    const chunks: Buffer[] = [];
    for await (const c of await xlsxStream('S', rows)) chunks.push(c as Buffer);
    expect(readXlsx(Buffer.concat(chunks), limits)).toEqual([['a', 'b <&> "c"'], rows[1]]);
  });

  it('reads shared strings, numbers, booleans and gaps of a deflated workbook', () => {
    const book = zip({
      'xl/sharedStrings.xml':
        '<sst><si><t>type</t></si><si><r><t>ques</t></r><r><t xml:space="preserve">tion </t></r></si></sst>',
      'xl/worksheets/sheet1.xml': sheet(
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
          '<row r="2"/>' +
          '<row r="3"><c r="A3"><v>3.5</v></c><c r="B3" t="b"><v>1</v></c><c r="C3" t="inlineStr"><is><t>&#65;&amp;</t></is></c></row>',
      ),
    });
    expect(readXlsx(book, limits)).toEqual([
      ['type', '', 'question '],
      ['3.5', 'true', 'A&'],
    ]);
  });

  it('shows a formula as a formula, never its cached result', () => {
    const book = zip({
      'xl/worksheets/sheet1.xml': sheet(
        '<row><c r="A1" t="str"><f>HYPERLINK("x")</f><v>innocent</v></c></row>',
      ),
    });
    expect(readXlsx(book, limits)).toEqual([['=HYPERLINK("x")']]);
  });

  it('reports which cells are formulas: text that starts with = is not one', () => {
    const book = zip({
      'xl/worksheets/sheet1.xml': sheet(
        '<row r="1"><c r="A1" t="inlineStr"><is><t>=1+1</t></is></c></row><row r="2"/>' +
          '<row r="3"><c r="B3"><f>1+1</f><v>2</v></c></row>',
      ),
    });
    const formulas = new Map<number, Set<number>>();
    expect(readXlsx(book, limits, formulas)).toEqual([['=1+1'], ['', '=1+1']]);
    // by the row of the ANSWER (the empty row is not in it) and the column
    expect([...formulas]).toEqual([[1, new Set([1])]]);
  });

  it.each([
    ['not a zip', Buffer.from('hello, this is not a workbook at all'), /not a readable/],
    ['a zip without a sheet', zip({ 'a.txt': 'x' }), /not a readable/],
    [
      'a bomb',
      zip({ 'xl/worksheets/sheet1.xml': sheet(' '.repeat(2 * 1024 * 1024)) }),
      /too large/,
    ],
    [
      'too many rows',
      zip({ 'xl/worksheets/sheet1.xml': sheet('<row><c><v>1</v></c></row>'.repeat(101)) }),
      /too many rows/,
    ],
    [
      'a far column',
      zip({ 'xl/worksheets/sheet1.xml': sheet('<row><c r="XFD1"><v>1</v></c></row>') }),
      /too many columns/,
    ],
    [
      'a missing shared string',
      zip({ 'xl/worksheets/sheet1.xml': sheet('<row><c t="s"><v>9</v></c></row>') }),
      /not a readable/,
    ],
  ])('refuses %s', (_, file, message) => {
    expect(() => readXlsx(file, limits)).toThrow(XlsxReadError);
    expect(() => readXlsx(file, limits)).toThrow(message);
  });

  it('never throws anything else on a damaged file', () => {
    const good = zip({ 'xl/worksheets/sheet1.xml': sheet('<row><c><v>1</v></c></row>') });
    for (let i = 0; i < good.length; i++) {
      const damaged = Buffer.from(good);
      damaged[i] = (damaged[i] as number) ^ 0xff;
      try {
        readXlsx(damaged, limits);
      } catch (err) {
        expect(err, `byte ${i}`).toBeInstanceOf(XlsxReadError);
      }
    }
  });
});
