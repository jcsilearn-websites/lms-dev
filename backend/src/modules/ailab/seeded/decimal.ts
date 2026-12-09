// Exact decimal arithmetic for comparing answers (no floating point anywhere). A value is n / 10^s.

export interface Dec {
  n: bigint;
  s: number;
}

const STRIP = /[\s,\u00a0₹$€£¥%]/g;

/** "₹ 1,23,456.50", "12.5 %", "-3" -> a Dec; anything else (letters, two points, an exponent) -> null */
export function parseDecimal(input: string): Dec | null {
  if (input.length > 40) return null;
  const t = input.replace(STRIP, '');
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return null;
  const frac = m[3] ?? '';
  if (frac.length > 12) return null;
  const n = BigInt(`${m[2]}${frac}`);
  return { n: m[1] === '-' ? -n : n, s: frac.length };
}

const pow10 = (k: number): bigint => 10n ** BigInt(k);
const at = (d: Dec, s: number): bigint => d.n * pow10(s - d.s);
const abs = (x: bigint): bigint => (x < 0n ? -x : x);

/** |a - e| <= abs  OR  |a - e| * 1000 <= relPermille * |e| */
export function withinTolerance(
  answer: Dec,
  expected: Dec,
  tol: { relPermille: number; abs: string },
): boolean {
  const absTol = parseDecimal(tol.abs) ?? { n: 0n, s: 0 };
  const s = Math.max(answer.s, expected.s, absTol.s);
  const diff = abs(at(answer, s) - at(expected, s));
  if (diff <= at(absTol, s)) return true;
  return diff * 1000n <= BigInt(tol.relPermille) * abs(at(expected, s));
}

/** the text an expected value is stored as: an exact decimal with `s` places */
export function formatDecimal(n: bigint, s: number): string {
  const neg = n < 0n;
  const digits = abs(n)
    .toString()
    .padStart(s + 1, '0');
  const body = s === 0 ? digits : `${digits.slice(0, -s)}.${digits.slice(-s)}`;
  return neg ? `-${body}` : body;
}

/** num / den rounded half away from zero to an integer (BigInt) */
export function divRound(num: bigint, den: bigint): bigint {
  if (den === 0n) throw new RangeError('division by zero');
  const neg = num < 0n !== den < 0n;
  const a = abs(num);
  const b = abs(den);
  const q = (2n * a + b) / (2n * b);
  return neg ? -q : q;
}

/** case-insensitive, whitespace-collapsed comparison key of a text answer */
export function textKey(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}
