import { type RejectCode, VideoRejectedError } from '../ffmpeg';

// What the transcoder must be told about a source (picture size, duration, frame rate, sound), read from the `moov` box of an
// MP4 / MOV file with a few range reads. The Transcoder API does not report them and ffprobe is not shipped to production.
// The input is untrusted: every offset is checked, boxes are walked with a bounded count, `moov` is size-limited.

/** Reads `length` bytes at `start` of the source (fewer at the end). */
export type RangeReader = (start: number, length: number) => Promise<Buffer>;

export interface Mp4Info {
  container: 'mp4' | 'mov';
  durationSeconds: number;
  /** display size: the track's rotation applied */
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  hasAudio: boolean;
}

const MAX_MOOV_BYTES = 64 * 1024 * 1024;
const MAX_BOXES = 4096;
const UNSUPPORTED = 'This video cannot be converted here. Upload it as an MP4 or MOV file.';
const DAMAGED = 'The video looks damaged and could not be read. Try exporting it again.';

const reject = (code: RejectCode, message: string) => new VideoRejectedError(code, message);

interface Box {
  type: string;
  body: Buffer;
}

/** The child boxes of a container's body. */
function boxes(buf: Buffer): Box[] {
  const out: Box[] = [];
  let at = 0;
  while (at + 8 <= buf.length && out.length < MAX_BOXES) {
    let size = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    let header = 8;
    if (size === 1) {
      if (at + 16 > buf.length) break;
      size = Number(buf.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) size = buf.length - at;
    if (size < header || at + size > buf.length) break;
    out.push({ type, body: buf.subarray(at + header, at + size) });
    at += size;
  }
  return out;
}

const child = (buf: Buffer | undefined, type: string): Buffer | undefined =>
  buf ? boxes(buf).find((b) => b.type === type)?.body : undefined;

/** timescale and duration of a `mvhd` / `mdhd` box (version 0: 32-bit times, version 1: 64-bit). */
function timing(body: Buffer): { timescale: number; duration: number } {
  if (body[0] === 1) {
    return { timescale: body.readUInt32BE(20), duration: Number(body.readBigUInt64BE(24)) };
  }
  return { timescale: body.readUInt32BE(12), duration: body.readUInt32BE(16) };
}

/** The top-level `moov` box, found by hopping over the others (it is often at the end of the file). */
async function findMoov(read: RangeReader, size: number): Promise<{ moov: Buffer; brand: string }> {
  let at = 0;
  let brand = '';
  for (let n = 0; n < MAX_BOXES && at + 8 <= size; n++) {
    const head = await read(at, 16);
    if (head.length < 8) break;
    let length = head.readUInt32BE(0);
    const type = head.toString('latin1', 4, 8);
    let header = 8;
    if (length === 1 && head.length >= 16) {
      length = Number(head.readBigUInt64BE(8));
      header = 16;
    } else if (length === 0) length = size - at;
    if (n === 0) {
      if (!['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].includes(type)) {
        throw reject('unsupported_format', UNSUPPORTED);
      }
      if (type === 'ftyp') brand = (await read(at + 8, 4)).toString('latin1');
    }
    if (length < header || at + length > size) break;
    if (type === 'moov') {
      if (length > MAX_MOOV_BYTES) throw reject('unsupported_format', UNSUPPORTED);
      return { moov: await read(at + header, length - header), brand };
    }
    at += length;
  }
  throw reject('corrupt', DAMAGED);
}

export async function probeMp4(read: RangeReader, size: number): Promise<Mp4Info> {
  const { moov, brand } = await findMoov(read, size);
  try {
    const mvhd = child(moov, 'mvhd');
    if (!mvhd) throw reject('corrupt', DAMAGED);
    const movie = timing(mvhd);
    const durationSeconds = movie.timescale > 0 ? movie.duration / movie.timescale : 0;

    let video: { width: number; height: number; fps: number; codec: string } | null = null;
    let audioCodec: string | null = null;
    for (const trak of boxes(moov).filter((b) => b.type === 'trak')) {
      const mdia = child(trak.body, 'mdia');
      const handler = child(mdia, 'hdlr')?.toString('latin1', 8, 12);
      const stbl = child(child(mdia, 'minf'), 'stbl');
      const stsd = child(stbl, 'stsd');
      const codec = stsd && stsd.length >= 16 ? stsd.toString('latin1', 12, 16).trim() : 'unknown';
      if (handler === 'soun') audioCodec ??= codec;
      if (handler !== 'vide' || video) continue;

      const tkhd = child(trak.body, 'tkhd');
      const mdhd = child(mdia, 'mdhd');
      if (!tkhd || !mdhd) throw reject('corrupt', DAMAGED);
      // the 3x3 matrix and the 16.16 width / height are the last 44 bytes of the box, in both versions
      const matrix = tkhd.length - 44;
      const sideways = tkhd.readInt32BE(matrix) === 0 && tkhd.readInt32BE(matrix + 16) === 0;
      let width = Math.round(tkhd.readUInt32BE(tkhd.length - 8) / 65536);
      let height = Math.round(tkhd.readUInt32BE(tkhd.length - 4) / 65536);
      if (sideways) [width, height] = [height, width];

      let samples = 0;
      const stts = child(stbl, 'stts');
      if (stts) {
        const entries = Math.min(stts.readUInt32BE(4), Math.floor((stts.length - 8) / 8));
        for (let i = 0; i < entries; i++) samples += stts.readUInt32BE(8 + i * 8);
      }
      const media = timing(mdhd);
      const seconds = media.timescale > 0 ? media.duration / media.timescale : 0;
      video = { width, height, fps: seconds > 0 && samples > 0 ? samples / seconds : 30, codec };
    }
    if (!video) throw reject('no_video', 'This file has no video picture.');
    return {
      container: brand === 'qt  ' ? 'mov' : 'mp4',
      durationSeconds,
      width: video.width,
      height: video.height,
      fps: video.fps,
      videoCodec: video.codec,
      audioCodec,
      hasAudio: audioCodec !== null,
    };
  } catch (err) {
    if (err instanceof VideoRejectedError) throw err;
    // a read past the end of a box: the file lies about its own structure
    if (err instanceof RangeError) throw reject('corrupt', DAMAGED);
    throw err;
  }
}
