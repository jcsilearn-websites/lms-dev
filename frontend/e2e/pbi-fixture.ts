import { crc32 } from 'node:zlib';

// A hand-written Power BI project folder as a stored ZIP (TMDL model + PBIR report), written from Microsoft's documentation of the
// Power BI Project format. NOT saved by Power BI Desktop: see docs/ailab.md ("what is not verified").

function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [path, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const name = Buffer.from(path);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x800, 6);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x800, 8);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  const n = Object.keys(files).length;
  end.writeUInt16LE(n, 8);
  end.writeUInt16LE(n, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const T = '\t';
const visual = (type: string) => JSON.stringify({ name: 'v', visual: { visualType: type } });

/** a project that passes every check (100 points) */
export function goodProject(): Buffer {
  const files: Record<string, string> = {
    'Sales.pbip': '{"version":"1.0"}',
    'Sales.SemanticModel/definition.pbism': '{"version":"4.0"}',
    'Sales.SemanticModel/definition/tables/Orders.tmdl': [
      'table Orders',
      `${T}measure 'Net Revenue' = SUMX(Orders, Orders[quantity] * Orders[unit_price])`,
      `${T}measure 'Share' = DIVIDE([Net Revenue], CALCULATE([Net Revenue], ALL(Orders)))`,
      `${T}measure 'Revenue YTD' = TOTALYTD([Net Revenue], Customers[signup_date])`,
      '',
    ].join('\n'),
    'Sales.SemanticModel/definition/tables/Customers.tmdl': 'table Customers\n',
    'Sales.SemanticModel/definition/tables/Products.tmdl': 'table Products\n',
    'Sales.SemanticModel/definition/relationships.tmdl': [
      'relationship a',
      `${T}fromColumn: Orders.customer_id`,
      `${T}toColumn: Customers.customer_id`,
      '',
      'relationship b',
      `${T}fromColumn: Orders.product_id`,
      `${T}toColumn: Products.product_id`,
      '',
    ].join('\n'),
    'Sales.Report/definition.pbir': '{"version":"4.0"}',
    'Sales.Report/definition/report.json': '{}',
    'Sales.Report/definition/pages/pages.json': '{"pageOrder":["p0","p1"]}',
    'Sales.Report/definition/pages/p0/page.json': '{"name":"p0","displayName":"Overview"}',
    'Sales.Report/definition/pages/p1/page.json': '{"name":"p1","displayName":"Detail"}',
  };
  const types: [string, string][] = [
    ['p0', 'slicer'],
    ['p0', 'card'],
    ['p0', 'clusteredColumnChart'],
    ['p1', 'lineChart'],
    ['p1', 'tableEx'],
  ];
  types.forEach(([page, type], n) => {
    files[`Sales.Report/definition/pages/${page}/visuals/v${n}/visual.json`] = visual(type);
  });
  return zip(files);
}

/** a ZIP that is not a Power BI project at all */
export const notAProject = (): Buffer => zip({ 'readme.txt': 'hello' });
