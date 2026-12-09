import { crc32, deflateRawSync } from 'node:zlib';

// A test-side ZIP builder: enough to make valid, damaged and hostile archives for the project inspector.
export interface FixtureEntry {
  name: string;
  data?: Buffer | string;
  method?: 0 | 8;
  /** what the directory claims as the uncompressed size (a lie when different from the data) */
  declaredSize?: number;
  flags?: number;
  crc?: number;
}

export function makeZip(entries: FixtureEntry[], opts: { comment?: string } = {}): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.from(e.data ?? '');
    const method = e.method ?? 8;
    const packed = method === 8 ? deflateRawSync(raw) : raw;
    const name = Buffer.from(e.name, 'utf8');
    const crc = e.crc ?? crc32(raw);
    const size = e.declaredSize ?? raw.length;
    const flags = (e.flags ?? 0) | 0x800;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(packed.length, 18);
    lh.writeUInt32LE(size, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, packed);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(packed.length, 20);
    ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += 30 + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(dir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, eocd, Buffer.from(opts.comment ?? '')]);
}

const T = '\t';
/** TMDL as Power BI Desktop writes it (tabs; documented syntax of "TMDL overview") */
export const TMDL = {
  'definition/database.tmdl': 'database\n\tcompatibilityLevel: 1601\n',
  'definition/model.tmdl':
    "model Model\n\tculture: en-US\n\nref table Orders\nref table Customers\nref table Products\nref table 'Calendar'\n",
  'definition/tables/Orders.tmdl': [
    'table Orders',
    `${T}lineageTag: 11111111-1111-1111-1111-111111111111`,
    '',
    '/// the headline',
    `${T}measure 'Net Revenue' = SUMX(Orders, Orders[quantity] * Orders[unit_price] * (1 - Orders[discount_pct] / 100))`,
    `${T}${T}formatString: #,0`,
    '',
    `${T}measure 'Revenue Share' = DIVIDE([Net Revenue], CALCULATE([Net Revenue], ALL(Orders)))`,
    '',
    `${T}measure 'Revenue YTD' =`,
    `${T}${T}${T}TOTALYTD([Net Revenue], 'Calendar'[Date])`,
    `${T}${T}formatString: #,0`,
    '',
    `${T}measure 'Order Count' = \`\`\``,
    `${T}${T}${T}VAR n = DISTINCTCOUNT(Orders[order_id])`,
    `${T}${T}${T}RETURN n`,
    `${T}${T}${T}\`\`\``,
    '',
    `${T}column order_id`,
    `${T}${T}dataType: string`,
    '',
    `${T}partition Orders = m`,
    `${T}${T}mode: import`,
    `${T}${T}source =`,
    `${T}${T}${T}${T}let Source = Csv.Document(File.Contents("orders.csv")) in Source`,
    '',
  ].join('\n'),
  'definition/tables/Customers.tmdl':
    'table Customers\n\tcolumn customer_id\n\t\tdataType: string\n',
  'definition/tables/Products.tmdl': 'table Products\n\tcolumn product_id\n\t\tdataType: string\n',
  'definition/tables/Calendar.tmdl': "table 'Calendar'\n\tcolumn Date\n\t\tdataType: dateTime\n",
  'definition/relationships.tmdl': [
    'relationship cdb6e6a9-c9d1-42b9-b9e0-484a1bc7e123',
    `${T}fromColumn: Orders.customer_id`,
    `${T}toColumn: Customers.customer_id`,
    '',
    'relationship 2b7c6e5d-0000-4000-8000-000000000002',
    `${T}fromColumn: Orders.product_id`,
    `${T}toColumn: Products.product_id`,
    '',
    'relationship 2b7c6e5d-0000-4000-8000-000000000003',
    `${T}fromColumn: Orders.order_date`,
    `${T}toColumn: 'Calendar'.Date`,
    '',
  ].join('\n'),
} as const;

const visual = (type: string) =>
  JSON.stringify({
    $schema: 'x',
    name: 'v',
    position: { x: 0, y: 0 },
    visual: { visualType: type },
  });
export const PBIR = (types: string[][]): Record<string, string> => {
  const out: Record<string, string> = {
    'definition/report.json': '{"$schema":"x"}',
    'definition/version.json': '{"version":"2.0.0"}',
    'definition/pages/pages.json': JSON.stringify({ pageOrder: types.map((_, i) => `page${i}`) }),
  };
  types.forEach((vs, i) => {
    out[`definition/pages/page${i}/page.json`] = JSON.stringify({
      name: `page${i}`,
      displayName: `Page ${i}`,
    });
    vs.forEach((t, j) => {
      out[`definition/pages/page${i}/visuals/v${i}_${j}/visual.json`] = visual(t);
    });
  });
  return out;
};
export const GOOD_VISUALS = [
  ['slicer', 'card', 'clusteredColumnChart'],
  ['lineChart', 'tableEx', 'textbox'],
];

export const LEGACY_REPORT = (types: string[][]): string =>
  JSON.stringify({
    sections: types.map((vs, i) => ({
      name: `s${i}`,
      displayName: `Page ${i}`,
      visualContainers: vs.map((t) => ({
        x: 0,
        y: 0,
        config: JSON.stringify({ name: 'c', singleVisual: { visualType: t } }),
      })),
    })),
  });

export const BIM = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    name: 'Model',
    compatibilityLevel: 1550,
    model: {
      tables: [
        {
          name: 'Orders',
          measures: [
            {
              name: 'Net Revenue',
              expression: 'SUMX(Orders, Orders[quantity] * Orders[unit_price])',
            },
            {
              name: 'Share',
              expression: [
                'DIVIDE(',
                '  [Net Revenue],',
                '  CALCULATE([Net Revenue], ALL(Orders)))',
              ],
            },
            {
              name: 'PY',
              expression: "CALCULATE([Net Revenue], SAMEPERIODLASTYEAR('Calendar'[Date]))",
            },
          ],
        },
        { name: 'Customers' },
        { name: 'Products' },
      ],
      relationships: [
        {
          name: 'a',
          fromTable: 'Orders',
          fromColumn: 'customer_id',
          toTable: 'Customers',
          toColumn: 'customer_id',
        },
        {
          name: 'b',
          fromTable: 'Orders',
          fromColumn: 'product_id',
          toTable: 'Products',
          toColumn: 'product_id',
        },
      ],
      ...over,
    },
  });

/** the files of a project folder, keyed by path under the top folder */
export function project(o: {
  model?: 'tmdl' | Record<string, string> | { bim: string };
  report?: 'pbir' | 'legacy' | Record<string, string> | null;
  top?: string;
}): FixtureEntry[] {
  const top = o.top ?? 'Sales';
  const files: Record<string, string> = {
    [`${top}.pbip`]: '{"version":"1.0","artifacts":[{"report":{"path":"Sales.Report"}}]}',
  };
  const m = o.model ?? 'tmdl';
  files[`${top}.SemanticModel/definition.pbism`] = '{"version":"4.0"}';
  if (m === 'tmdl')
    for (const [k, v] of Object.entries(TMDL)) files[`${top}.SemanticModel/${k}`] = v;
  else if ('bim' in m && typeof m.bim === 'string') files[`${top}.SemanticModel/model.bim`] = m.bim;
  else
    for (const [k, v] of Object.entries(m as Record<string, string>))
      files[`${top}.SemanticModel/${k}`] = v;
  const r = o.report === undefined ? 'pbir' : o.report;
  files[`${top}.Report/definition.pbir`] = '{"version":"4.0"}';
  if (r === 'pbir')
    for (const [k, v] of Object.entries(PBIR(GOOD_VISUALS))) files[`${top}.Report/${k}`] = v;
  else if (r === 'legacy') files[`${top}.Report/report.json`] = LEGACY_REPORT(GOOD_VISUALS);
  else if (r) for (const [k, v] of Object.entries(r)) files[`${top}.Report/${k}`] = v;
  return Object.entries(files).map(([name, data]) => ({ name, data }));
}
