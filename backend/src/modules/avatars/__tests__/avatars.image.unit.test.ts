import { describe, expect, it } from 'vitest';
import { checkAvatar, readWebp } from '../avatars.image';
import { fakeWebp } from './fake-webp';

describe('profile photo validation (from the bytes)', () => {
  it('reads the size of lossy, lossless and extended files', () => {
    for (const kind of ['VP8 ', 'VP8L', 'VP8X'] as const) {
      expect(readWebp(fakeWebp({ width: 256, kind }))).toEqual({ width: 256, height: 256 });
    }
  });
  it('accepts a square photo between 64 and 512 px', () => {
    expect(checkAvatar(fakeWebp({ width: 256 }))).toEqual({ ok: true, width: 256 });
    expect(checkAvatar(fakeWebp({ width: 64 })).ok).toBe(true);
    expect(checkAvatar(fakeWebp({ width: 512 })).ok).toBe(true);
  });
  it('refuses a size that is not square or outside 64 to 512', () => {
    for (const [w, h] of [
      [256, 200],
      [32, 32],
      [600, 600],
    ] as const) {
      expect(checkAvatar(fakeWebp({ width: w, height: h }))).toEqual({
        ok: false,
        reason: 'bad_size',
      });
    }
  });
  it('refuses a file that is too large, too small or not WebP at all', () => {
    expect(checkAvatar(fakeWebp({ width: 256, size: 200 * 1024 + 1 }))).toEqual({
      ok: false,
      reason: 'too_large',
    });
    expect(checkAvatar(Buffer.alloc(10))).toEqual({ ok: false, reason: 'too_small' });
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(300),
    ]);
    expect(checkAvatar(png)).toEqual({ ok: false, reason: 'not_webp' });
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(300)}</svg>`);
    expect(checkAvatar(svg)).toEqual({ ok: false, reason: 'not_webp' });
  });
  it('refuses a RIFF whose declared length does not match', () => {
    const b = fakeWebp({ width: 256 });
    b.writeUInt32LE(9999, 4);
    expect(checkAvatar(b)).toEqual({ ok: false, reason: 'not_webp' });
  });
});
