import { promisify } from 'node:util';
import { crc32, inflateRaw } from 'node:zlib';

// A small, defensive ZIP reader for UNTRUSTED uploads (the Power BI project inspector, ADR 0034). Entries are matched by name and read into
// memory one at a time; nothing is ever extracted to disk. The limits are enforced while reading: the entry count and the declared
// uncompressed total are checked on the central directory BEFORE anything is inflated, and every inflate is capped at the entry's declared
// size, so a zip bomb (or an entry that lies about its size) stops early. ZIP64, encryption and exotic methods are refused plainly.

const inflate = promisify(inflateRaw);

export type ZipFailure =
  | 'not_a_zip'
  | 'too_many_entries'
  | 'too_big'
  | 'unsafe_name'
  | 'nested_archive'
  | 'unsupported'
  | 'corrupt';
export class ZipReadError extends Error {
  constructor(
    readonly failure: ZipFailure,
    message: string,
  ) {
    super(message);
    this.name = 'ZipReadError';
  }
}

export interface ZipItem {
  name: string;
  size: number;
  compressedSize: number;
  method: number;
  crc: number;
  encrypted: boolean;
  offset: number;
}
export interface ZipLimits {
  maxEntries: number;
  maxUncompressed: number;
}

const NESTED = /\.(zip|pbix|pbit|7z|rar|gz|tgz|tar|jar|cab)$/i;

/** the central directory, with every limit and name rule applied; directories are skipped */
export function listZip(buf: Buffer, limits: ZipLimits): ZipItem[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipReadError('not_a_zip', 'The file is not a ZIP archive');
  const count = buf.readUInt16LE(eocd + 10);
  const dirSize = buf.readUInt32LE(eocd + 12);
  const dirOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff)
    throw new ZipReadError('unsupported', 'ZIP64 archives are not supported');
  if (count > limits.maxEntries)
    throw new ZipReadError('too_many_entries', `The ZIP has more than ${limits.maxEntries} files`);
  if (dirOffset + dirSize > eocd) throw new ZipReadError('corrupt', 'The ZIP directory is damaged');

  const items: ZipItem[] = [];
  let pos = dirOffset;
  let declared = 0;
  for (let n = 0; n < count; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50)
      throw new ZipReadError('corrupt', 'The ZIP directory is damaged');
    const flags = buf.readUInt16LE(pos + 8);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const raw = buf.subarray(pos + 46, pos + 46 + nameLen);
    if (raw.length !== nameLen) throw new ZipReadError('corrupt', 'The ZIP directory is damaged');
    const name = raw.toString(flags & 0x800 ? 'utf8' : 'latin1');
    const size = buf.readUInt32LE(pos + 24);
    const item: ZipItem = {
      name,
      size,
      compressedSize: buf.readUInt32LE(pos + 20),
      method: buf.readUInt16LE(pos + 10),
      crc: buf.readUInt32LE(pos + 16),
      encrypted: (flags & 1) !== 0,
      offset: buf.readUInt32LE(pos + 42),
    };
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // a folder entry
    if (
      name.startsWith('/') ||
      name.includes('\\') ||
      /^[a-zA-Z]:/.test(name) ||
      name.split('/').some((s) => s === '..' || s === '.' || s === '')
    )
      throw new ZipReadError('unsafe_name', 'The ZIP contains a file with an unsafe path');
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters in a name are exactly what is refused
    if (/[\u0000-\u001f\u007f]/.test(name))
      throw new ZipReadError('unsafe_name', 'The ZIP contains a file with an unsafe name');
    if (NESTED.test(name))
      throw new ZipReadError(
        'nested_archive',
        'The ZIP contains another archive; zip the project folder itself',
      );
    declared += size;
    if (declared > limits.maxUncompressed)
      throw new ZipReadError('too_big', 'The project is larger than 20 MB when unpacked');
    items.push(item);
  }
  return items;
}

/** one entry's bytes: bounded by its declared size, size and CRC checked; the event loop is yielded to first */
export async function readItem(buf: Buffer, item: ZipItem): Promise<Buffer> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  if (item.encrypted) throw new ZipReadError('unsupported', 'The ZIP is password protected');
  if (item.method !== 0 && item.method !== 8)
    throw new ZipReadError(
      'unsupported',
      'The ZIP uses a compression method that is not supported',
    );
  const o = item.offset;
  if (o + 30 > buf.length || buf.readUInt32LE(o) !== 0x04034b50)
    throw new ZipReadError('corrupt', 'The ZIP is damaged');
  const start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
  const end = start + item.compressedSize;
  if (end > buf.length) throw new ZipReadError('corrupt', 'The ZIP is damaged');
  const packed = buf.subarray(start, end);
  let data: Buffer;
  try {
    data =
      item.method === 0
        ? Buffer.from(packed)
        : await inflate(packed, { maxOutputLength: Math.max(item.size, 1) });
  } catch {
    // a stream longer than it declared (a bomb or a lie), or not deflate data at all
    throw new ZipReadError('corrupt', 'The ZIP is damaged or lies about its sizes');
  }
  if (data.length !== item.size || crc32(data) !== item.crc)
    throw new ZipReadError('corrupt', 'The ZIP is damaged (a file does not match its checksum)');
  return data;
}
