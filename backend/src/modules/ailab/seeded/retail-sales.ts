import { csvLine } from '../../../core/csv';
import { divRound, formatDecimal } from './decimal';
import type { Rng } from './prng';
import type { ChallengeDefinition, GeneratedFile, Params, QuestionSpec } from './types';

// "Retail Sales Analysis" (Power BI practice, ADR 0034): three related CSVs of a fictional retailer, 24 months, ~3,000 orders, with
// deterministic data-quality issues the learner must handle. ALL MONEY is integer: a price is in minor units (paise); a line's net value is
// qty * price_minor * (100 - discount_pct) in "pips" (1/10,000 of a rupee), so no float touches the generator or the answer key.
// ANY change to the generator, the questions or the key must raise VERSION (test/ailab.seeded.test.ts holds a golden hash and says so).

export const RETAIL_KEY = 'retail-sales';
export const RETAIL_VERSION = 1;

const REGIONS = ['North', 'South', 'East', 'West', 'Central'] as const;
const REGION_WEIGHTS = [26, 24, 18, 20, 12];
const CATEGORIES = ['Electronics', 'Furniture', 'Clothing', 'Kitchen', 'Sports'] as const;
const PRICE_RANGE: Record<(typeof CATEGORIES)[number], [number, number]> = {
  Electronics: [1500, 45000],
  Furniture: [3000, 38000],
  Clothing: [400, 4500],
  Kitchen: [250, 9000],
  Sports: [300, 12000],
};
const PRODUCT_NAMES: Record<(typeof CATEGORIES)[number], string[]> = {
  Electronics: [
    'Phone',
    'Laptop',
    'Tablet',
    'Headphones',
    'Smart Watch',
    'Speaker',
    'Camera',
    'Monitor',
  ],
  Furniture: [
    'Desk',
    'Chair',
    'Bookshelf',
    'Sofa',
    'Wardrobe',
    'Bed Frame',
    'Side Table',
    'Cabinet',
  ],
  Clothing: ['Jacket', 'Shirt', 'Jeans', 'Kurta', 'Sweater', 'Dress', 'Scarf', 'Shoes'],
  Kitchen: [
    'Mixer',
    'Kettle',
    'Cookware Set',
    'Toaster',
    'Blender',
    'Knife Set',
    'Pressure Cooker',
    'Dinner Set',
  ],
  Sports: [
    'Cricket Bat',
    'Football',
    'Yoga Mat',
    'Dumbbells',
    'Tennis Racket',
    'Cycle',
    'Helmet',
    'Badminton Set',
  ],
};
const FIRST = [
  'Aarav',
  'Diya',
  'Kabir',
  'Meera',
  'Rohan',
  'Isha',
  'Vikram',
  'Anaya',
  'Arjun',
  'Tara',
  'Neel',
  'Riya',
  'Dev',
  'Sana',
  'Karan',
  'Pooja',
  'Yash',
  'Nisha',
  'Om',
  'Lata',
  'Hari',
  'Zoya',
  'Veer',
  'Mina',
  'Ravi',
  'Esha',
  'Jay',
  'Uma',
  'Ishan',
  'Kiara',
  'Sahil',
  'Naina',
  'Tejas',
  'Alia',
  'Manav',
  'Sia',
  'Dhruv',
  'Ria',
  'Aman',
  'Jiya',
];
const LAST = [
  'Rao',
  'Iyer',
  'Menon',
  'Nair',
  'Shah',
  'Patel',
  'Gupta',
  'Reddy',
  'Das',
  'Bose',
  'Kapoor',
  'Joshi',
  'Pillai',
  'Kulkarni',
  'Mehta',
  'Sinha',
  'Verma',
  'Chopra',
  'Desai',
  'Ghosh',
  'Hegde',
  'Jain',
  'Khanna',
  'Lal',
  'Malhotra',
  'Naidu',
  'Oberoi',
  'Pande',
  'Rastogi',
  'Sethi',
  'Thakur',
  'Varma',
  'Wadhwa',
  'Yadav',
  'Zaveri',
  'Bhat',
  'Chandra',
  'Dutta',
  'Fernandes',
  'Gill',
];
const CITIES = [
  'Chennai',
  'Coimbatore',
  'Madurai',
  'Bengaluru',
  'Mysuru',
  'Kochi',
  'Hyderabad',
  'Pune',
  'Mumbai',
  'Delhi',
  'Kolkata',
  'Ahmedabad',
];
const SEGMENTS = ['Consumer', 'Corporate', 'Home Office'];

const MONTHS = 24;
const FIRST_YEAR = 2024;
const ORDERS = 3000;
const CUSTOMERS = 1200;
const DUPLICATES = 25;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const ym = (i: number): string =>
  `${FIRST_YEAR + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const monthLabel = (key: string): string =>
  `${MONTH_NAMES[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;
const daysIn = (i: number): number =>
  new Date(Date.UTC(FIRST_YEAR + Math.floor(i / 12), (i % 12) + 1, 0)).getUTCDate();

const csv = (header: string[], rows: string[][]): Buffer =>
  Buffer.from([header, ...rows].map((r) => csvLine(r)).join(''), 'utf8');
const money = (minor: number): string =>
  `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;

function generate(rng: Rng): { files: GeneratedFile[]; params: Params } {
  const rProducts = rng.fork('products');
  const rCustomers = rng.fork('customers');
  const rOrders = rng.fork('orders');
  const rNoise = rng.fork('noise');
  const rParams = rng.fork('params');

  // products: 5 categories x 8
  const products: { id: string; name: string; category: string; price: number; cost: number }[] =
    [];
  for (const cat of CATEGORIES) {
    const [lo, hi] = PRICE_RANGE[cat];
    for (const name of PRODUCT_NAMES[cat]) {
      const price = rProducts.range(lo, hi) * 100 + rProducts.pick([0, 50, 99]);
      products.push({
        id: `P${String(products.length + 1).padStart(3, '0')}`,
        name,
        category: cat,
        price,
        cost: Math.round((price * rProducts.range(55, 75)) / 100),
      });
    }
  }
  const customers = Array.from({ length: CUSTOMERS }, (_, i) => ({
    id: `C${String(i + 1).padStart(4, '0')}`,
    name: `${rCustomers.pick(FIRST)} ${rCustomers.pick(LAST)}`,
    segment: SEGMENTS[rCustomers.weighted([60, 28, 12])] as string,
    city: rCustomers.pick(CITIES),
  }));

  // orders
  const monthWeights = Array.from(
    { length: MONTHS },
    (_, i) => 100 + i * 3 + ([10, 11].includes(i % 12) ? 40 : 0),
  );
  const orders: string[][] = [];
  for (let i = 0; i < ORDERS; i++) {
    const m = rOrders.weighted(monthWeights);
    const day = rOrders.range(1, daysIn(m));
    const cust = rOrders.chance(1, 5)
      ? customers[rOrders.int(120)]
      : customers[rOrders.int(CUSTOMERS)];
    const prod = products[rOrders.int(products.length)];
    if (!cust || !prod) throw new Error('generator: empty list');
    const qty = [1, 1, 1, 2, 2, 3, 4, 6][rOrders.int(8)] as number;
    const discount = [0, 0, 0, 5, 5, 10, 15, 20][rOrders.int(8)] as number;
    const region = REGIONS[rOrders.weighted(REGION_WEIGHTS)] as string;
    orders.push([
      `${m}`,
      `${day}`,
      cust.id,
      prod.id,
      region,
      `${qty}`,
      money(prod.price),
      `${discount}`,
    ]);
  }
  // date order, then ids in that order
  orders.sort((x, y) => Number(x[0]) - Number(y[0]) || Number(x[1]) - Number(y[1]));
  const lines = orders.map((o, i) => {
    let region = o[4] as string;
    const roll = rNoise.int(100);
    if (roll < 3) region = '';
    else if (roll < 15) region = region.toUpperCase();
    else if (roll < 23) region = region.toLowerCase();
    else if (roll < 33) region = rNoise.pick([` ${region}`, `${region} `, ` ${region} `]);
    const m = Number(o[0]);
    return [
      `ORD-${String(10001 + i)}`,
      `${ym(m)}-${String(o[1]).padStart(2, '0')}`,
      o[2] as string,
      o[3] as string,
      region,
      o[5] as string,
      o[6] as string,
      o[7] as string,
    ];
  });
  // exact duplicates, appended at random places
  const out = [...lines];
  for (const idx of rNoise
    .shuffle(Array.from({ length: lines.length }, (_, i) => i))
    .slice(0, DUPLICATES)) {
    out.splice(rNoise.int(out.length + 1), 0, lines[idx] as string[]);
  }

  // what the questions name: from this member's seed alone
  const askMonth = rParams.int(MONTHS);
  let growthMonth = 1 + rParams.int(MONTHS - 1);
  if (growthMonth === askMonth) growthMonth = growthMonth === MONTHS - 1 ? 1 : growthMonth + 1;
  const params: Params = {
    month: ym(askMonth),
    growthMonth: ym(growthMonth),
    category: rParams.pick(CATEGORIES),
  };
  return {
    files: [
      {
        name: 'orders.csv',
        contentType: 'text/csv; charset=utf-8',
        content: csv(
          [
            'order_id',
            'order_date',
            'customer_id',
            'product_id',
            'region',
            'quantity',
            'unit_price',
            'discount_pct',
          ],
          out,
        ),
      },
      {
        name: 'customers.csv',
        contentType: 'text/csv; charset=utf-8',
        content: csv(
          ['customer_id', 'name', 'segment', 'city'],
          customers.map((c) => [c.id, c.name, c.segment, c.city]),
        ),
      },
      {
        name: 'products.csv',
        contentType: 'text/csv; charset=utf-8',
        content: csv(
          ['product_id', 'product_name', 'category', 'unit_cost'],
          products.map((p) => [p.id, p.name, p.category, money(p.cost)]),
        ),
      },
    ],
    params,
  };
}

// ---------------------------------------------------------------- the answer key: parsed back from the text the learner downloads
function parseCsv(buf: Buffer): Record<string, string>[] {
  const text = buf.toString('utf8');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') cell += ch;
  }
  const header = rows.shift() ?? [];
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}
/** "1250.50" -> 125050 (integer minor units, from the text, no float) */
function minorOf(text: string): bigint {
  const [whole = '0', frac = ''] = text.trim().split('.');
  return BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0').slice(0, 2));
}

function answerKey(files: readonly GeneratedFile[], params: Params): Record<string, string> {
  const file = (name: string) => {
    const f = files.find((x) => x.name === name);
    if (!f) throw new Error(`generated file missing: ${name}`);
    return parseCsv(f.content);
  };
  const categoryOf = new Map(
    file('products.csv').map((p) => [p.product_id as string, p.category as string]),
  );
  const seen = new Set<string>();
  const orders: {
    month: string;
    customer: string;
    region: string;
    category: string;
    pips: bigint;
  }[] = [];
  for (const o of file('orders.csv')) {
    const id = o.order_id as string;
    if (seen.has(id)) continue; // keep the first row of an order_id
    seen.add(id);
    orders.push({
      month: (o.order_date as string).slice(0, 7),
      customer: o.customer_id as string,
      region: (o.region as string).trim().toLowerCase(),
      category: categoryOf.get(o.product_id as string) ?? '',
      pips:
        BigInt(o.quantity as string) *
        minorOf(o.unit_price as string) *
        BigInt(100 - Number(o.discount_pct)),
    });
  }
  const sum = (f: (o: (typeof orders)[number]) => boolean): bigint =>
    orders.filter(f).reduce((s, o) => s + o.pips, 0n);

  const total = sum(() => true);
  const byRegion = new Map<string, bigint>();
  for (const o of orders)
    if (o.region !== '') byRegion.set(o.region, (byRegion.get(o.region) ?? 0n) + o.pips);
  const top = [...byRegion.entries()].sort((a, b) =>
    a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] > b[1] ? -1 : 1,
  )[0];
  const inCat = orders.filter((o) => o.category === params.category);
  const perCustomer = new Map<string, number>();
  for (const o of orders) perCustomer.set(o.customer, (perCustomer.get(o.customer) ?? 0) + 1);
  const prev = (m: string): string => {
    const [y, mo] = [Number(m.slice(0, 4)), Number(m.slice(5))];
    return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
  };
  const gNow = sum((o) => o.month === params.growthMonth);
  const gPrev = sum((o) => o.month === prev(params.growthMonth as string));

  return {
    net_revenue: formatDecimal(total, 4),
    top_region: top ? `${top[0].charAt(0).toUpperCase()}${top[0].slice(1)}` : '',
    month_revenue: formatDecimal(
      sum((o) => o.month === params.month),
      4,
    ),
    category_aov: formatDecimal(
      inCat.length === 0
        ? 0n
        : divRound(
            inCat.reduce((s, o) => s + o.pips, 0n),
            BigInt(inCat.length),
          ),
      4,
    ),
    repeat_customers: String([...perCustomer.values()].filter((n) => n > 2).length),
    mom_growth: formatDecimal(gPrev === 0n ? 0n : divRound((gNow - gPrev) * 10000n, gPrev), 2),
  };
}

const money_tol = { relPermille: 5, abs: '0.01' };
const q = (
  id: string,
  kind: 'number' | 'text',
  tolerance: QuestionSpec['tolerance'],
  text: QuestionSpec['text'],
): QuestionSpec => ({ id, kind, tolerance, text });
const DEDUPE =
  'First remove duplicate order_id rows (keep one row per order_id; the repeated rows are identical).';

export const retailSales: ChallengeDefinition = {
  key: RETAIL_KEY,
  version: RETAIL_VERSION,
  domain: 'data',
  title: 'Retail Sales Analysis',
  brief:
    'A fictional retailer gave you three CSV files: orders, customers and products. Load them in Power BI Desktop, clean them, build the model and answer six questions. The files have data-quality problems on purpose: blank regions, repeated order ids, and regions typed in different cases with stray spaces. Each question says exactly how to treat them. Net revenue of a row is quantity x unit_price x (1 - discount_pct / 100).',
  generate,
  fileNames: ['orders.csv', 'customers.csv', 'products.csv'],
  questions: [
    q(
      'net_revenue',
      'number',
      money_tol,
      () => `${DEDUPE} What is the total net revenue of all orders, in rupees?`,
    ),
    q(
      'top_region',
      'text',
      { relPermille: 0, abs: '0' },
      () =>
        `${DEDUPE} Trim spaces and treat upper and lower case as the same region (north = North = " NORTH "), ignore orders whose region is blank, and find the region with the highest net revenue. Type its name.`,
    ),
    q(
      'month_revenue',
      'number',
      money_tol,
      (p) =>
        `${DEDUPE} What is the net revenue of the orders dated in ${monthLabel(p.month as string)}, in rupees? (Orders with a blank region still count.)`,
    ),
    q(
      'category_aov',
      'number',
      money_tol,
      (p) =>
        `${DEDUPE} What is the average order value (net revenue per order; every row is one order) of the orders for products in the ${p.category} category, in rupees?`,
    ),
    q(
      'repeat_customers',
      'number',
      { relPermille: 0, abs: '0' },
      () => `${DEDUPE} How many customers placed more than 2 orders?`,
    ),
    q(
      'mom_growth',
      'number',
      money_tol,
      (p) =>
        `${DEDUPE} By what percentage did net revenue in ${monthLabel(p.growthMonth as string)} grow compared with the month before it? Give the percentage with 2 decimals; use a minus sign for a fall.`,
    ),
  ],
  answerKey,
  hints: [
    {
      questionId: 'net_revenue',
      text: 'Remove duplicates on order_id in Power Query, then: Net Revenue = SUMX(Orders, Orders[quantity] * Orders[unit_price] * (1 - Orders[discount_pct] / 100))',
    },
    {
      questionId: 'top_region',
      text: 'Transform > Format > Trim and Capitalize Each Word on region (keep the rows with a blank region: they count in other questions), then rank without the blank: Top Region = CALCULATE(SELECTEDVALUE(Orders[region]), TOPN(1, FILTER(VALUES(Orders[region]), Orders[region] <> ""), [Net Revenue]))',
    },
    {
      questionId: 'month_revenue',
      text: "Month Revenue = CALCULATE([Net Revenue], FILTER(ALL('Calendar'), 'Calendar'[Year] = <year> && 'Calendar'[MonthNumber] = <month>))",
    },
    {
      questionId: 'category_aov',
      text: 'Category AOV = DIVIDE(CALCULATE([Net Revenue], Products[category] = "<category>"), CALCULATE(DISTINCTCOUNT(Orders[order_id]), Products[category] = "<category>"))',
    },
    {
      questionId: 'repeat_customers',
      text: 'Repeat Customers = COUNTROWS(FILTER(VALUES(Customers[customer_id]), CALCULATE(DISTINCTCOUNT(Orders[order_id])) > 2))',
    },
    {
      questionId: 'mom_growth',
      text: "MoM Growth % = VAR prev = CALCULATE([Net Revenue], DATEADD('Calendar'[Date], -1, MONTH)) RETURN DIVIDE([Net Revenue] - prev, prev) * 100",
    },
  ],
};
