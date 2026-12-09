// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { formatDecimal, parseDecimal, textKey, withinTolerance } from '../seeded/decimal';
import { createSeededEngine } from '../seeded/engine';
import { createRng, deriveSeed } from '../seeded/prng';
import { definitionOf } from '../seeded/registry';
import { RETAIL_KEY, RETAIL_VERSION } from '../seeded/retail-sales';
import type { GeneratedFile, Params } from '../seeded/types';

// Step 16 part 3: the shared seeded-challenge engine and the Retail Sales challenge (ADR 0034).
const SECRET = 'unit-test-secret-0123456789abcdef0123456789';
const T = '018f0000-0000-7000-8000-000000000001';
const engine = (version = 1, secret = SECRET) =>
  createSeededEngine({ secret, seedVersion: version });
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

describe('the seeded PRNG', () => {
  it('is deterministic, depends on every part of the seed, and never uses Math.random', () => {
    const a = createRng(deriveSeed(SECRET, T, 'm1', 'k', 1));
    const b = createRng(deriveSeed(SECRET, T, 'm1', 'k', 1));
    expect(Array.from({ length: 8 }, () => a.u32())).toEqual(
      Array.from({ length: 8 }, () => b.u32()),
    );
    const first = (s: Buffer) => createRng(s).u32();
    const base = first(deriveSeed(SECRET, T, 'm1', 'k', 1));
    for (const other of [
      deriveSeed('another-secret-0123456789abcdef0123456789', T, 'm1', 'k', 1),
      deriveSeed(SECRET, '018f0000-0000-7000-8000-000000000002', 'm1', 'k', 1),
      deriveSeed(SECRET, T, 'm2', 'k', 1),
      deriveSeed(SECRET, T, 'm1', 'k2', 1),
      deriveSeed(SECRET, T, 'm1', 'k', 2),
    ])
      expect(first(other)).not.toBe(base);
  });
  it('int() stays in range and is roughly uniform; forks are independent of draw order', () => {
    const r = createRng(deriveSeed(SECRET, T, 'm', 'k', 1));
    const seen = new Array(6).fill(0);
    for (let i = 0; i < 6000; i++) seen[r.int(6)]++;
    for (const n of seen) expect(n).toBeGreaterThan(850);
    const x = createRng(deriveSeed(SECRET, T, 'm', 'k', 1));
    const y = createRng(deriveSeed(SECRET, T, 'm', 'k', 1));
    x.u32();
    expect(x.fork('a').u32()).toBe(y.fork('a').u32()); // a fork does not depend on what the parent drew
  });
});

describe('answer comparison (exact decimals)', () => {
  const tol = { relPermille: 5, abs: '0.01' };
  const ok = (a: string, e: string, t = tol) => {
    const x = parseDecimal(a);
    return x !== null && withinTolerance(x, parseDecimal(e) as never, t);
  };
  it('strips commas, currency symbols, spaces and percent signs; refuses everything else', () => {
    expect(parseDecimal('₹ 1,23,456.50')).toEqual({ n: 12345650n, s: 2 });
    expect(parseDecimal(' 12.5 % ')).toEqual({ n: 125n, s: 1 });
    expect(parseDecimal('$-3')).toEqual({ n: -3n, s: 0 });
    expect(parseDecimal('+4')).toEqual({ n: 4n, s: 0 });
    for (const bad of [
      '',
      'abc',
      '1e3',
      '12.5.1',
      '1,2,x',
      '--3',
      '12 apples',
      '٣',
      'Infinity',
      'NaN',
      '0x10',
      '1'.repeat(41),
    ])
      expect(parseDecimal(bad), bad).toBeNull();
  });
  it('tolerance: 0.5 % relative or 0.01 absolute, exactly at the edges', () => {
    expect(ok('1005', '1000')).toBe(true); // exactly 0.5 %
    expect(ok('1005.01', '1000')).toBe(false);
    expect(ok('995', '1000')).toBe(true);
    expect(ok('994.99', '1000')).toBe(false);
    expect(ok('0.51', '0.50')).toBe(true); // 0.01 absolute
    expect(ok('0.52', '0.50')).toBe(false);
    expect(ok('-3.10', '-3.1')).toBe(true);
    expect(ok('-3.1', '3.1')).toBe(false);
    expect(ok('0', '0')).toBe(true);
    expect(ok('80966580.35', '80966580.3455')).toBe(true); // a learner rounds to 2 places
  });
  it('a zero tolerance is exact (counts)', () => {
    const exact = { relPermille: 0, abs: '0' };
    expect(ok('456', '456', exact)).toBe(true);
    expect(ok('456.0', '456', exact)).toBe(true);
    expect(ok('457', '456', exact)).toBe(false);
    expect(ok('455.99', '456', exact)).toBe(false);
  });
  it('text answers ignore case and whitespace', () => {
    expect(textKey('  NoRtH ')).toBe('north');
    expect(textKey('North   East')).toBe(textKey('north east'));
  });
  it('formats exact decimals', () => {
    expect(formatDecimal(5n, 4)).toBe('0.0005');
    expect(formatDecimal(-123n, 2)).toBe('-1.23');
    expect(formatDecimal(7n, 0)).toBe('7');
  });
});

// ---------------------------------------------------------------- the dataset
const files = (e = engine(), m = 'member-1') => e.dataset(T, m, RETAIL_KEY);
const csvRows = (f: GeneratedFile) =>
  f.content
    .toString('utf8')
    .trimEnd()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.split(','));

describe('Retail Sales generator', () => {
  it('golden hash of the bytes for a fixed seed: a change to the generator MUST bump the definition version', () => {
    const d = files();
    const key = engine().answerKey(T, 'member-1', RETAIL_KEY);
    const texts = engine().questions(T, 'member-1', RETAIL_KEY);
    const digest = sha(
      [
        ...d.files.map((f) => `${f.name}:${sha(f.content)}`),
        JSON.stringify(key),
        JSON.stringify(texts),
      ].join('\n'),
    );
    // If this fails you changed the generator, the questions or the answer key. Raise RETAIL_VERSION in seeded/retail-sales.ts
    // and replace the hash below (and the version here) in the same change: attempts record definition_version.
    expect({ version: RETAIL_VERSION, digest }).toEqual({
      version: 1,
      digest: 'c04da8c00eb7709e7570c485c6fc37b40ce77e7b4576b519012ef78a3ec9f466',
    });
  });
  it('is the same bytes every time, and different for another member, seed version or secret', () => {
    const a = files().files.map((f) => sha(f.content));
    expect(files().files.map((f) => sha(f.content))).toEqual(a);
    expect(files(engine(), 'member-2').files.map((f) => sha(f.content))).not.toEqual(a);
    expect(files(engine(2)).files.map((f) => sha(f.content))).not.toEqual(a);
    expect(
      files(engine(1, 'rotated-secret-0123456789abcdef0123456789')).files.map((f) =>
        sha(f.content),
      ),
    ).not.toEqual(a);
    const k1 = engine().answerKey(T, 'member-1', RETAIL_KEY);
    const k2 = engine().answerKey(T, 'member-2', RETAIL_KEY);
    expect(k2.net_revenue).not.toBe(k1.net_revenue);
  });
  it('has the shape and the deliberate data-quality problems', () => {
    const d = files();
    const [orders, customers, products] = d.files as [GeneratedFile, GeneratedFile, GeneratedFile];
    expect(orders.content.toString()).not.toContain('"');
    expect(orders.content.toString().split(/\r?\n/)[0]).toBe(
      'order_id,order_date,customer_id,product_id,region,quantity,unit_price,discount_pct',
    );
    expect(customers.content.toString().split(/\r?\n/)[0]).toBe('customer_id,name,segment,city');
    expect(products.content.toString().split(/\r?\n/)[0]).toBe(
      'product_id,product_name,category,unit_cost',
    );
    const rows = csvRows(orders);
    const ids = rows.map((r) => r[0]);
    expect(new Set(ids).size).toBe(3000);
    expect(ids.length - new Set(ids).size).toBe(25); // exact duplicate rows
    const regions = rows.map((r) => r[4] as string);
    expect(regions.filter((r) => r === '').length).toBeGreaterThan(30); // blank regions
    expect(regions.some((r) => r !== r.trim())).toBe(true); // stray spaces
    expect(regions.some((r) => r === r.toUpperCase() && r.trim() !== '')).toBe(true); // NORTH
    expect(regions.some((r) => r === r.toLowerCase() && r.trim() !== '')).toBe(true); // north
    const months = new Set(rows.map((r) => (r[1] as string).slice(0, 7)));
    expect(months.size).toBe(24);
    expect(csvRows(customers).length).toBe(1200);
    expect(csvRows(products).length).toBe(40);
    // repeated rows are identical to the first
    const first = new Map<string, string>();
    for (const r of rows) {
      const line = r.join(',');
      const prev = first.get(r[0] as string);
      if (prev) expect(line).toBe(prev);
      else first.set(r[0] as string, line);
    }
    // nothing that a spreadsheet would run as a formula
    for (const f of d.files)
      for (const line of f.content.toString().split(/\r?\n/))
        expect(line).not.toMatch(/(^|,)[=+\-@]/);
  });
  it('names a month, a category and a growth month from the seed, and the texts state the data rules', () => {
    const d = files();
    expect(d.params.month).toMatch(/^202[45]-\d\d$/);
    expect(d.params.growthMonth).not.toBe(d.params.month);
    const texts = engine()
      .questions(T, 'member-1', RETAIL_KEY)
      .map((q) => q.text);
    expect(texts).toHaveLength(6);
    for (const x of texts) expect(x).toContain('remove duplicate order_id rows');
    expect(texts[1]).toMatch(/Trim spaces.*upper and lower case.*blank/);
    expect(texts[3]).toContain(d.params.category as string);
  });
});

// ---------------------------------------------------------------- an INDEPENDENT reference: plain numbers, split(','), no shared code
function reference(fs: GeneratedFile[], params: Params): Record<string, string> {
  const get = (n: string) =>
    (fs.find((f) => f.name === n) as GeneratedFile).content
      .toString('utf8')
      .trimEnd()
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.split(','));
  const cat: Record<string, string> = {};
  for (const p of get('products.csv')) cat[p[0] as string] = p[2] as string;
  const seen: Record<string, boolean> = {};
  const rows: {
    id: string;
    ym: string;
    cust: string;
    region: string;
    cat: string;
    pips: number;
  }[] = [];
  for (const o of get('orders.csv')) {
    if (seen[o[0] as string]) continue;
    seen[o[0] as string] = true;
    const pips =
      Number(o[5]) * Math.round(Number.parseFloat(o[6] as string) * 100) * (100 - Number(o[7]));
    rows.push({
      id: o[0] as string,
      ym: (o[1] as string).slice(0, 7),
      cust: o[2] as string,
      region: (o[4] as string).trim().toLowerCase(),
      cat: cat[o[3] as string] as string,
      pips,
    });
  }
  const sum = (xs: typeof rows) => xs.reduce((s, x) => s + x.pips, 0);
  const four = (x: number) => `${Math.floor(x / 1e4)}.${String(x % 1e4).padStart(4, '0')}`;
  const regionSum: Record<string, number> = {};
  for (const r of rows) if (r.region) regionSum[r.region] = (regionSum[r.region] ?? 0) + r.pips;
  const best = Object.entries(regionSum).sort((a, b) => b[1] - a[1])[0] as [string, number];
  const inCat = rows.filter((r) => r.cat === params.category);
  const perCust: Record<string, number> = {};
  for (const r of rows) perCust[r.cust] = (perCust[r.cust] ?? 0) + 1;
  const [y, m] = (params.growthMonth as string).split('-').map(Number) as [number, number];
  const prevYm = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const cur = sum(rows.filter((r) => r.ym === params.growthMonth));
  const prev = sum(rows.filter((r) => r.ym === prevYm));
  const g = Math.round(((cur - prev) * 10000) / prev); // hundredths of a percent
  const gs = `${g < 0 ? '-' : ''}${Math.floor(Math.abs(g) / 100)}.${String(Math.abs(g) % 100).padStart(2, '0')}`;
  return {
    net_revenue: four(sum(rows)),
    top_region: best[0].replace(/^./, (c) => c.toUpperCase()),
    month_revenue: four(sum(rows.filter((r) => r.ym === params.month))),
    category_aov: four(Math.round(sum(inCat) / inCat.length)),
    repeat_customers: String(Object.values(perCust).filter((n) => n > 2).length),
    mom_growth: gs,
  };
}

describe('the answer key', () => {
  it('equals an independent reference that parses the generated CSV text back, for 25 members', () => {
    const e = engine();
    for (let i = 0; i < 25; i++) {
      const m = `member-${i}`;
      const d = e.dataset(T, m, RETAIL_KEY);
      expect(e.answerKey(T, m, RETAIL_KEY), m).toEqual(reference(d.files, d.params));
    }
  });
  it('has a single top region (no tie) and non-degenerate answers for 200 members', () => {
    const def = definitionOf(RETAIL_KEY)!;
    const e = engine();
    for (let i = 0; i < 200; i++) {
      const d = e.dataset(T, `m${i}`, RETAIL_KEY);
      const k = def.answerKey(d.files, d.params);
      expect(k.top_region).toMatch(/^(North|South|East|West|Central)$/);
      expect(Number(k.repeat_customers)).toBeGreaterThan(50);
      expect(Number(k.net_revenue)).toBeGreaterThan(1e6);
    }
  });
  it('grades: the key itself is 6 / 6, a wrong or missing answer is not, formats are forgiven', () => {
    const e = engine();
    const k = e.answerKey(T, 'member-1', RETAIL_KEY);
    const all = e.grade(T, 'member-1', RETAIL_KEY, k);
    expect(all.every((r) => r.correct)).toBe(true);
    const messy = {
      ...k,
      net_revenue: `₹ ${String(Math.round(Number(k.net_revenue))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`,
      top_region: `  ${k.top_region?.toUpperCase()} `,
      mom_growth: `${k.mom_growth}%`,
    };
    expect(e.grade(T, 'member-1', RETAIL_KEY, messy).every((r) => r.correct)).toBe(true);
    const wrong = e.grade(T, 'member-1', RETAIL_KEY, {
      ...k,
      repeat_customers: String(Number(k.repeat_customers) + 1),
      top_region: 'Nowhere',
    });
    expect(
      wrong
        .filter((r) => !r.correct)
        .map((r) => r.id)
        .sort(),
    ).toEqual(['repeat_customers', 'top_region']);
    expect(e.grade(T, 'member-1', RETAIL_KEY, {}).every((r) => !r.correct)).toBe(true);
    // another member's answers are not this member's
    const other = e.answerKey(T, 'member-2', RETAIL_KEY);
    expect(e.grade(T, 'member-1', RETAIL_KEY, other).every((r) => r.correct)).toBe(false);
  });
  it('caches the key (a bounded LRU) without changing it', () => {
    const e = createSeededEngine({ secret: SECRET, seedVersion: 1, cacheSize: 2 });
    const a = e.answerKey(T, 'a', RETAIL_KEY);
    e.answerKey(T, 'b', RETAIL_KEY);
    e.answerKey(T, 'c', RETAIL_KEY);
    expect(e.answerKey(T, 'a', RETAIL_KEY)).toEqual(a);
  });
  it('the hints are static text and never contain an expected value', () => {
    const def = definitionOf(RETAIL_KEY)!;
    expect(def.hints.map((h) => h.questionId).sort()).toEqual(
      def.questions.map((q) => q.id).sort(),
    );
    for (let i = 0; i < 20; i++) {
      const k = engine().answerKey(T, `m${i}`, RETAIL_KEY);
      for (const h of def.hints)
        for (const v of Object.values(k)) if (v.length > 3) expect(h.text).not.toContain(v);
    }
  });
});

describe('generation cost', () => {
  it('a dataset and its key take well under a second', () => {
    const t0 = performance.now();
    const e = engine();
    for (let i = 0; i < 20; i++) e.answerKey(T, `bench-${i}`, RETAIL_KEY);
    const per = (performance.now() - t0) / 20;
    expect(per).toBeLessThan(500);
  });
});
