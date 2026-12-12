// Validation of an uploaded profile photo, from the BYTES (never from a header the client sent): a WebP file, square, 64 to 512 px,
// at most 200 KB. The browser makes it (canvas re-encoding also strips every piece of metadata); this checks that what arrived is
// exactly that and nothing else (never SVG, never a script in an image container).

export const MAX_AVATAR_BYTES = 200 * 1024;
export const MIN_AVATAR_BYTES = 100;
export const MIN_SIDE = 64;
export const MAX_SIDE = 512;

export interface WebpInfo {
  width: number;
  height: number;
}

/** The pixel size of a WebP file, or null when the bytes are not a well-formed WebP (lossy VP8, lossless VP8L or extended VP8X). */
export function readWebp(b: Buffer): WebpInfo | null {
  if (b.length < 30) return null;
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  // the RIFF size says how long the file is: it must match what arrived
  if (b.readUInt32LE(4) + 8 !== b.length) return null;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') {
    const width = 1 + b.readUIntLE(24, 3);
    const height = 1 + b.readUIntLE(27, 3);
    return { width, height };
  }
  if (kind === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
  }
  if (kind === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

export type AvatarVerdict =
  | { ok: true; width: number }
  | { ok: false; reason: 'too_large' | 'too_small' | 'not_webp' | 'bad_size' };

export function checkAvatar(bytes: Buffer): AvatarVerdict {
  if (bytes.length > MAX_AVATAR_BYTES) return { ok: false, reason: 'too_large' };
  if (bytes.length < MIN_AVATAR_BYTES) return { ok: false, reason: 'too_small' };
  const info = readWebp(bytes);
  if (!info) return { ok: false, reason: 'not_webp' };
  if (info.width !== info.height || info.width < MIN_SIDE || info.width > MAX_SIDE) {
    return { ok: false, reason: 'bad_size' };
  }
  return { ok: true, width: info.width };
}
