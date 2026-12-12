/** A minimal WebP-shaped buffer: the headers the checker reads, padded to `size`. */
export function fakeWebp(opts: {
  width: number;
  height?: number;
  kind?: 'VP8 ' | 'VP8L' | 'VP8X';
  size?: number;
}): Buffer {
  const { width, kind = 'VP8 ', size = 400 } = opts;
  const height = opts.height ?? width;
  const b = Buffer.alloc(size);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(size - 8, 4);
  b.write('WEBP', 8, 'latin1');
  b.write(kind, 12, 'latin1');
  b.writeUInt32LE(size - 20, 16);
  if (kind === 'VP8 ') {
    b[23] = 0x9d;
    b[24] = 0x01;
    b[25] = 0x2a;
    b.writeUInt16LE(width, 26);
    b.writeUInt16LE(height, 28);
  } else if (kind === 'VP8L') {
    b[20] = 0x2f;
    b.writeUInt32LE(((width - 1) | ((height - 1) << 14)) >>> 0, 21);
  } else {
    b.writeUIntLE(width - 1, 24, 3);
    b.writeUIntLE(height - 1, 27, 3);
  }
  return b;
}
