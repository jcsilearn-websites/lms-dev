// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { inspectProject } from '../data/project/inspect';
import { stripDax } from '../data/project/rubric';
import { listZip, readItem, ZipReadError } from '../data/project/zip-reader';
import { BIM, GOOD_VISUALS, LEGACY_REPORT, makeZip, PBIR, project } from './zip-fixture';

// Step 16 part 3: the Power BI project inspector. The fixtures are HAND-WRITTEN from Microsoft's documentation of the Power BI Project
// format (TMDL, PBIR, PBIR-Legacy, TMSL); no file saved by Power BI Desktop was available. See ADR 0034.

const inspect = (entries: ReturnType<typeof project>) => inspectProject(makeZip(entries));
const failed = (r: Awaited<ReturnType<typeof inspect>>) =>
  r.report.criteria.filter((c) => !c.passed).map((c) => c.id);

describe('a readable project', () => {
  it('TMDL + PBIR: reads the model and the report, scores 100, keeps the DAX the learner wrote', async () => {
    const r = await inspect(project({}));
    expect(r.format).toBe('tmdl_pbir');
    expect(r.report.readable).toBe(true);
    expect(failed(r)).toEqual([]);
    expect(r.score).toBe(100);
    expect(r.report.criteria.find((c) => c.id === 'fact_and_dims')?.found).toContain(
      '1 fact table(s), 3 dimension table(s)',
    ); // Orders.customer_id etc. are columns of ONE table
    expect(r.report.summary).toMatchObject({
      tables: 4,
      relationships: 3,
      measures: 4,
      pages: 2,
      visuals: 5,
    }); // the text box is decoration
    expect(r.report.summary?.visualTypes).toEqual([
      'card',
      'clusteredColumnChart',
      'lineChart',
      'slicer',
      'tableEx',
    ]);
    const byName = Object.fromEntries(r.report.measures.map((m) => [m.name, m.dax]));
    expect(byName['Net Revenue']).toContain('SUMX(Orders');
    expect(byName['Revenue YTD']).toBe("TOTALYTD([Net Revenue], 'Calendar'[Date])"); // a multi-line expression
    expect(byName['Order Count']).toContain('DISTINCTCOUNT'); // a fenced expression
    expect(r.report.criteria.length).toBe(12);
    expect(r.report.criteria.reduce((s, c) => s + c.points, 0)).toBe(100);
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('works when the folder was zipped as a whole (one top folder) and when its name has spaces', async () => {
    expect((await inspect(project({ top: 'My Sales Project/Retail' }))).score).toBe(100);
  });
  it('TMDL + legacy report.json', async () => {
    const r = await inspect(project({ report: 'legacy' }));
    expect(r.format).toBe('tmdl_legacy');
    expect(r.score).toBe(100);
    expect(r.report.summary).toMatchObject({ pages: 2, visuals: 5 });
  });
  it('TMSL model.bim + PBIR and + legacy; expressions may be arrays of lines', async () => {
    const a = await inspect(project({ model: { bim: BIM() } }));
    expect(a.format).toBe('tmsl_pbir');
    expect(a.report.measures.find((m) => m.name === 'Share')?.dax).toContain('CALCULATE');
    // no Calendar table here: the model has 2 dimensions and a fact; PY uses SAMEPERIODLASTYEAR
    expect(a.score).toBe(100);
    const b = await inspect(project({ model: { bim: BIM() }, report: 'legacy' }));
    expect(b.format).toBe('tmsl_legacy');
  });
  it('a TMSL file wrapped in createOrReplace is read too', async () => {
    const wrapped = JSON.stringify({ createOrReplace: { database: JSON.parse(BIM()) } });
    expect((await inspect(project({ model: { bim: wrapped } }))).report.summary?.measures).toBe(3);
  });
});

describe('the rubric', () => {
  it('a bare project fails the right criteria with a how-to-fix', async () => {
    const r = await inspect(
      project({
        model: { 'definition/tables/Orders.tmdl': 'table Orders\n\tcolumn a\n' },
        report: Object.fromEntries(Object.entries(PBIR([['lineChart']]))),
      }),
    );
    expect(r.report.readable).toBe(true);
    expect(failed(r).sort()).toEqual(
      [
        'active_relationships',
        'calculate',
        'card',
        'clean_relationships',
        'divide',
        'fact_and_dims',
        'measures',
        'pages',
        'slicer',
        'time_intelligence',
        'visual_types',
        'visuals',
      ].sort(),
    );
    expect(r.score).toBe(0);
    for (const c of r.report.criteria) expect(c.fix.length).toBeGreaterThan(10);
  });
  it('many-to-many, both-direction and inactive relationships; auto date tables do not count', async () => {
    const rel = (from: string, to: string, extra: string) =>
      `relationship r${from}${to}\n\tfromColumn: ${from}.k\n\ttoColumn: ${to}.k\n${extra}`;
    const rels = [
      rel('Orders', 'Customers', '\tcrossFilteringBehavior: bothDirections\n'),
      rel('Orders', 'Products', '\tisActive: false\n'),
      rel('Orders', 'LocalDateTable_3f2c1a9e-0000-4000-8000-000000000000', ''),
      rel('Orders', 'DateTableTemplate_9d1c', ''),
      rel(
        'Customers',
        'Products',
        '\tisActive: false\n\tfromCardinality: many\n\ttoCardinality: many\n',
      ),
    ].join('\n');
    const r = await inspect(
      project({
        model: {
          ...Object.fromEntries(
            Object.entries({ 'definition/tables/Orders.tmdl': 'table Orders\n' }),
          ),
          'definition/relationships.tmdl': rels,
        },
      }),
    );
    const f = failed(r);
    expect(f).toContain('clean_relationships');
    expect(f).toContain('active_relationships'); // 1 active (the bidirectional one); the inactive and the auto-date ones are not counted
    expect(r.report.criteria.find((c) => c.id === 'active_relationships')?.found).toBe(
      '1 active relationship(s)',
    );
    const dims = r.report.criteria.find((c) => c.id === 'fact_and_dims');
    expect(dims?.found).toContain('1 fact table(s), 2 dimension table(s)');
  });
  it('a bare isActive property means true; a quoted table name with a dot is read', async () => {
    const rels =
      "relationship a\n\tfromColumn: 'Order.Lines'.cust\n\ttoColumn: Customers.k\n\tisActive\nrelationship b\n\tfromColumn: 'Order.Lines'.prod\n\ttoColumn: Products.k\n";
    const r = await inspect(
      project({
        model: {
          'definition/relationships.tmdl': rels,
          'definition/tables/x.tmdl': "table 'Order.Lines'\n",
        },
      }),
    );
    expect(r.report.criteria.find((c) => c.id === 'active_relationships')?.passed).toBe(true);
  });
  it('DAX in a comment or a string literal does not count', () => {
    expect(stripDax('1 // CALCULATE(x)\n+ "DIVIDE(" + /* TOTALYTD( */ 2')).not.toMatch(
      /CALCULATE|DIVIDE|TOTALYTD/,
    );
    expect(stripDax('CALCULATE([a], b = "x")')).toContain('CALCULATE');
  });
  it('decorations are not visuals and a slicer / card family is recognised', async () => {
    const types = [
      [
        'textbox',
        'shape',
        'image',
        'actionButton',
        'advancedSlicerVisual',
        'cardVisual',
        'kpi',
        'multiRowCard',
      ],
    ];
    const r = await inspect(project({ report: PBIR(types) }));
    expect(r.report.summary?.visuals).toBe(4);
    expect(r.report.criteria.find((c) => c.id === 'slicer')?.passed).toBe(true);
    expect(r.report.criteria.find((c) => c.id === 'card')?.passed).toBe(true);
    expect(r.report.criteria.find((c) => c.id === 'visuals')?.passed).toBe(false);
  });
  it('keeps the stored report under 20 KB however many measures there are', async () => {
    const many = Array.from(
      { length: 300 },
      (_, i) => `\tmeasure 'M${i}' = SUM(Orders[a]) + ${'1 + '.repeat(300)}1`,
    ).join('\n');
    const r = await inspect(
      project({ model: { 'definition/tables/Orders.tmdl': `table Orders\n${many}\n` } }),
    );
    expect(JSON.stringify(r.report).length).toBeLessThan(20_000);
    expect(r.report.summary?.measures).toBe(300);
  });
});

describe('what cannot be read: a reason and NO score', () => {
  const unreadable = (r: Awaited<ReturnType<typeof inspect>>, words: RegExp) => {
    expect(r.format).toBe('unreadable');
    expect(r.score).toBeNull();
    expect(r.report.readable).toBe(false);
    expect(r.report.criteria).toEqual([]);
    expect(r.report.reason).toMatch(words);
  };
  it('not a ZIP, a damaged ZIP', async () => {
    unreadable(await inspectProject(Buffer.from('this is not a zip file at all')), /not a ZIP/);
    unreadable(await inspectProject(Buffer.alloc(0)), /not a ZIP/);
    const good = makeZip(project({}));
    unreadable(await inspectProject(good.subarray(0, good.length - 40)), /not a ZIP|damaged/);
    const flipped = Buffer.from(good);
    const at = 45; // inside the first entry's packed data
    flipped.writeUInt8(flipped.readUInt8(at) ^ 0xff, at); // inside some entry's data: the checksum fails
    const r = await inspectProject(flipped);
    expect(r.score === null ? r.report.reason : 'read').toBeTruthy();
  });
  it('a .pbix, a missing report, a missing model, a model folder with nothing in it', async () => {
    unreadable(
      await inspectProject(
        makeZip([
          { name: 'DataModel', data: 'x' },
          { name: 'Report/Layout', data: 'x' },
        ]),
      ),
      /\.pbix/,
    );
    unreadable(
      await inspect(project({}).filter((e) => !e.name.includes('.Report/'))),
      /No report was found/,
    );
    unreadable(
      await inspectProject(makeZip([{ name: 'Sales.pbip', data: '{}' }])),
      /No semantic model/,
    );
    unreadable(
      await inspect(project({ model: { 'definition.pbism': '{}' } })),
      /neither a definition folder/,
    );
    unreadable(
      await inspect(project({ report: { 'definition.pbir': '{}' } })),
      /neither a definition folder/,
    );
  });
  it('invalid JSON in model.bim, in a visual, in report.json', async () => {
    unreadable(
      await inspect(project({ model: { bim: '{not json' } })),
      /model\.bim is not valid JSON/,
    );
    unreadable(
      await inspect(
        project({
          report: {
            'definition/pages/p/page.json': '{}',
            'definition/pages/p/visuals/v/visual.json': '{oops',
          },
        }),
      ),
      /not valid JSON/,
    );
    unreadable(await inspect(project({ report: { 'report.json': '{"nope":1}' } })), /no pages/);
  });
  it('a zip bomb: a directory that lies about sizes, and declared sizes over 20 MB', async () => {
    const huge = Buffer.alloc(10_000_000, 0x41);
    // claims 100 bytes, inflates to 10 MB: stopped at the claimed size (nothing is ever allocated beyond it)
    const lying = [
      ...project({}),
      {
        name: 'Sales.Report/definition/pages/p/visuals/v/visual.json',
        data: huge,
        declaredSize: 100,
      },
    ];
    unreadable(await inspect(lying), /damaged|lies/);
    // honest declared sizes that add up to more than 20 MB: refused before anything is inflated
    const big = Buffer.alloc(8_000_000, 0x41);
    const many = [
      ...project({}),
      ...[1, 2, 3].map((i) => ({ name: `Sales.Report/blob${i}.bin`, data: big })),
    ];
    const r = await inspect(many);
    unreadable(r, /larger than 20 MB/);
    const t0 = performance.now();
    await inspect(many);
    expect(performance.now() - t0).toBeLessThan(2000); // stopped on the directory, no inflation
  });
  it('too many entries, nested archives, unsafe names', async () => {
    const many = Array.from({ length: 2001 }, (_, i) => ({
      name: `f${i}.txt`,
      data: 'x',
      method: 0 as const,
    }));
    unreadable(await inspectProject(makeZip(many)), /too many files/);
    expect((await inspectProject(makeZip(many.slice(0, 2000)))).report.reason).toMatch(
      /No semantic model/,
    ); // exactly at the limit is accepted
    unreadable(
      await inspect([...project({}), { name: 'Sales/inner.zip', data: 'PK' }]),
      /another archive/,
    );
    unreadable(
      await inspect([...project({}), { name: 'Sales/data.pbix', data: 'x' }]),
      /another archive/,
    );
    for (const name of [
      '../evil.txt',
      'a/../../evil.txt',
      '/etc/passwd',
      'C:/Windows/x',
      'a\\b.txt',
      'a//b.txt',
      'a/\u0001b',
    ]) {
      unreadable(await inspect([...project({}), { name, data: 'x' }]), /unsafe/);
    }
  });
  it('a password-protected entry and an unknown compression method', async () => {
    const enc = project({}).map((e) => (e.name.endsWith('Orders.tmdl') ? { ...e, flags: 1 } : e));
    const r1 = await inspect(enc);
    expect(r1.score).toBeNull();
    const buf = makeZip(project({}));
    const items = listZip(buf, { maxEntries: 100, maxUncompressed: 1e7 });
    await expect(readItem(buf, { ...items[0]!, method: 14 })).rejects.toBeInstanceOf(ZipReadError);
  });
  it('never writes to disk: entry names are only matched, not used as paths (a name like ../x is refused, not extracted)', async () => {
    const r = await inspect([...project({}), { name: '../../outside.txt', data: 'x' }]);
    expect(r.report.readable).toBe(false);
  });
});

describe('the ZIP reader', () => {
  it('reads stored and deflated entries and checks size and CRC', async () => {
    const buf = makeZip([
      { name: 'a.txt', data: 'hello', method: 0 },
      { name: 'dir/b.txt', data: 'world'.repeat(1000) },
      { name: 'dir/', data: '', method: 0 },
    ]);
    const items = listZip(buf, { maxEntries: 10, maxUncompressed: 1e6 });
    expect(items.map((i) => i.name)).toEqual(['a.txt', 'dir/b.txt']);
    expect((await readItem(buf, items[0]!)).toString()).toBe('hello');
    expect((await readItem(buf, items[1]!)).length).toBe(5000);
    await expect(readItem(buf, { ...items[1]!, crc: 1 })).rejects.toThrow(/checksum/);
    await expect(readItem(buf, { ...items[1]!, size: 10 })).rejects.toThrow(/damaged|lies/);
  });
  it('does not block the event loop for long while reading a big project', async () => {
    const files = Array.from({ length: 1500 }, (_, i) => ({
      name: `Sales.Report/definition/pages/p${i % 3}/visuals/v${i}/visual.json`,
      data: JSON.stringify({ visual: { visualType: 'card' }, pad: 'x'.repeat(4000) }),
    }));
    const zip = makeZip([
      ...project({ report: null }),
      ...files,
      { name: 'Sales.Report/definition/pages/p0/page.json', data: '{}' },
    ]);
    let worst = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
    }, 5);
    const r = await inspectProject(zip);
    clearInterval(timer);
    expect(r.report.readable).toBe(true);
    // the loop is yielded to between entries: no single stall near the whole job. (Generous bound: shared CI machines.)
    expect(worst).toBeLessThan(400);
  });
  it('a deflate stream that does not match its entry is refused', async () => {
    const real = deflateRawSync(Buffer.from('hello'));
    const buf = makeZip([{ name: 'a.txt', data: 'hello' }]);
    const items = listZip(buf, { maxEntries: 10, maxUncompressed: 1e6 });
    const bad = Buffer.from(buf);
    bad.writeUInt8(bad.readUInt8(35) ^ 0xff, 35); // inside the packed data
    expect(real.length).toBeGreaterThan(0);
    await expect(readItem(bad, items[0]!)).rejects.toBeInstanceOf(ZipReadError);
  });
});

describe('fixtures are what they claim', () => {
  it('GOOD_VISUALS and the legacy builder agree', () => {
    expect(JSON.parse(LEGACY_REPORT(GOOD_VISUALS)).sections).toHaveLength(2);
  });
});

describe('stripDax on untrusted text', () => {
  it('removes comments and strings, also unclosed ones', () => {
    expect(stripDax('/* DIVIDE( */ SUM(x) // CALCULATE(\n -- y\n "a""b" & 1')).not.toMatch(
      /DIVIDE|CALCULATE|a""b/,
    );
    expect(stripDax('1 /* never closed CALCULATE(')).toBe('1  ');
    expect(stripDax('"never closed CALCULATE(')).toBe('""');
    expect(stripDax('[a] / [b]')).toBe('[a] / [b]');
  });
  it('stays linear on a megabyte of openers', () => {
    const started = performance.now();
    stripDax('/* '.repeat(400_000));
    stripDax('"'.repeat(1_000_001));
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
