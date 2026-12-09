import { createHash, createHmac } from 'node:crypto';

// Deterministic per-member randomness (ADR 0034). NEVER Math.random: a dataset must be the same bytes every time it is asked for.
// seed = HMAC-SHA256(AILAB_SEED_SECRET, tenantId | memberId | challengeKey | seedVersion); the generator is sfc32 over four 32-bit words of it.

export function deriveSeed(
  secret: string,
  tenantId: string,
  memberId: string,
  challengeKey: string,
  seedVersion: number,
): Buffer {
  return createHmac('sha256', secret)
    .update(`${tenantId}|${memberId}|${challengeKey}|${seedVersion}`)
    .digest();
}

export interface Rng {
  /** an unsigned 32-bit integer */
  u32(): number;
  /** 0 .. n-1, without modulo bias */
  int(n: number): number;
  /** lo .. hi inclusive */
  range(lo: number, hi: number): number;
  pick<T>(items: readonly T[]): T;
  /** true with probability num / den */
  chance(num: number, den: number): boolean;
  /** an index by integer weights */
  weighted(weights: readonly number[]): number;
  /** a Fisher-Yates shuffle of a copy */
  shuffle<T>(items: readonly T[]): T[];
  /** an independent generator for one purpose (so that adding a draw in one place never moves another) */
  fork(label: string): Rng;
}

export function createRng(seed: Buffer): Rng {
  let a = seed.readUInt32LE(0);
  let b = seed.readUInt32LE(4);
  let c = seed.readUInt32LE(8);
  let d = seed.readUInt32LE(12);
  const u32 = (): number => {
    // sfc32 (Chris Doty-Humphrey)
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 15; i++) u32();
  const int = (n: number): number => {
    if (!Number.isInteger(n) || n < 1 || n > 0x1_0000_0000) throw new RangeError('int(n): bad n');
    const limit = 0x1_0000_0000 - (0x1_0000_0000 % n);
    for (;;) {
      const x = u32();
      if (x < limit) return x % n;
    }
  };
  const rng: Rng = {
    u32,
    int,
    range: (lo, hi) => lo + int(hi - lo + 1),
    pick: (items) => {
      const v = items[int(items.length)];
      if (v === undefined) throw new RangeError('pick from an empty list');
      return v;
    },
    chance: (num, den) => int(den) < num,
    weighted: (weights) => {
      const total = weights.reduce((s, w) => s + w, 0);
      let x = int(total);
      for (let i = 0; i < weights.length; i++) {
        x -= weights[i] as number;
        if (x < 0) return i;
      }
      return weights.length - 1;
    },
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        [out[i], out[j]] = [out[j] as (typeof out)[number], out[i] as (typeof out)[number]];
      }
      return out;
    },
    fork: (label) =>
      createRng(createHash('sha256').update(seed).update('|fork|').update(label).digest()),
  };
  return rng;
}
