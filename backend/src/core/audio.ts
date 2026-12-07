// What an uploaded sound file really is and how long it plays, read from its bytes (production has no ffmpeg, and the type a browser
// declares is never trusted). Five containers, the ones browsers record and people upload: MP3, WAV, Ogg (Opus / Vorbis), WebM, MP4 / M4A
// (also the fragmented MP4 Safari records). A file with a picture track is refused. The duration comes from the container's own
// timing, so a deliberately forged file can understate it: the SIZE limit is what bounds such a file.
// Pure: no I/O, never throws on hostile input (null = not an acceptable audio file).

export type AudioMime = 'audio/mpeg' | 'audio/wav' | 'audio/ogg' | 'audio/mp4' | 'audio/webm';
export interface AudioInfo {
  mime: AudioMime;
  durationMs: number;
}

export const AUDIO_EXTENSIONS: Readonly<Record<string, AudioMime>> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  webm: 'audio/webm',
  weba: 'audio/webm',
};
export const AUDIO_MIME_TYPES = [
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/webm',
] as const;

const tag = (b: Buffer, at: number, s: string) => b.toString('latin1', at, at + s.length) === s;

// ------------------------------------------------------------------ WAV
function wav(b: Buffer): number | null {
  let byteRate = 0;
  let data = 0;
  for (let at = 12; at + 8 <= b.length; ) {
    const size = b.readUInt32LE(at + 4);
    if (tag(b, at, 'fmt ') && at + 20 <= b.length) byteRate = b.readUInt32LE(at + 16);
    if (tag(b, at, 'data')) data += Math.min(size, b.length - at - 8);
    at += 8 + size + (size & 1);
  }
  return byteRate > 0 && data > 0 ? (data * 1000) / byteRate : null;
}

// ------------------------------------------------------------------ MP3
const V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000],
};

/** The length in bytes and the seconds of the layer III frame at `at`, or null. */
function frame(b: Buffer, at: number): { length: number; seconds: number } | null {
  if (at + 4 > b.length || b[at] !== 0xff) return null;
  const b1 = b[at + 1] as number;
  const b2 = b[at + 2] as number;
  if ((b1 & 0xe0) !== 0xe0 || (b1 & 0x06) !== 0x02) return null;
  const version = (b1 >> 3) & 3;
  const rate = RATES[version]?.[(b2 >> 2) & 3];
  const kbps = (version === 3 ? V1_L3 : V2_L3)[b2 >> 4];
  if (!rate || !kbps) return null;
  const samples = version === 3 ? 1152 : 576;
  const length = Math.floor(((samples / 8) * kbps * 1000) / rate) + ((b2 >> 1) & 1);
  return { length, seconds: samples / rate };
}

function mp3(b: Buffer): number | null {
  let at = 0;
  if (tag(b, 0, 'ID3') && b.length > 10) {
    const size =
      (((b[6] as number) & 0x7f) << 21) |
      (((b[7] as number) & 0x7f) << 14) |
      (((b[8] as number) & 0x7f) << 7) |
      ((b[9] as number) & 0x7f);
    at = 10 + size + ((b[5] as number) & 0x10 ? 10 : 0);
  }
  let frames = 0;
  let seconds = 0;
  while (at < b.length) {
    const f = frame(b, at);
    if (!f) break;
    frames += 1;
    seconds += f.seconds;
    at += f.length;
  }
  // a few real frames in a row, and nothing large left over (an ID3v1 tag or padding is fine)
  return frames >= 3 && b.length - at <= 4096 ? seconds * 1000 : null;
}

// ------------------------------------------------------------------ Ogg
function ogg(b: Buffer): number | null {
  let rate = 0;
  let preSkip = 0;
  let serial: number | null = null;
  let last = 0n;
  for (let at = 0; at + 27 <= b.length && tag(b, at, 'OggS'); ) {
    const segments = b[at + 26] as number;
    if (at + 27 + segments > b.length) break;
    let size = 0;
    for (let i = 0; i < segments; i++) size += b[at + 27 + i] as number;
    const body = at + 27 + segments;
    const s = b.readUInt32LE(at + 14);
    if (serial === null) {
      serial = s;
      if (tag(b, body, 'OpusHead') && body + 12 <= b.length) {
        rate = 48000;
        preSkip = b.readUInt16LE(body + 10);
      } else if (tag(b, body, '\x01vorbis') && body + 16 <= b.length) {
        rate = b.readUInt32LE(body + 12);
      } else return null; // video (Theora) or an unknown codec
    } else if (s !== serial) return null; // a second stream
    const granule = b.readBigInt64LE(at + 6);
    if (granule > last) last = granule;
    at = body + size;
  }
  if (rate <= 0 || last <= BigInt(preSkip)) return null;
  return (Number(last - BigInt(preSkip)) * 1000) / rate;
}

// ------------------------------------------------------------------ WebM (EBML)
const MASTERS = new Set([0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0]);

/** A variable-length number: [value, bytes used]. `keepMarker` for element ids. -1 = "unknown size". */
function vint(b: Buffer, at: number, keepMarker: boolean): [number, number] | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  const len = Math.clz32(first) - 23;
  if (at + len > b.length) return null;
  let value = keepMarker ? first : first & (0xff >> len);
  let allOnes = value === 0xff >> len;
  for (let i = 1; i < len; i++) {
    const x = b[at + i] as number;
    value = value * 256 + x;
    allOnes &&= x === 0xff;
  }
  return [!keepMarker && allOnes ? -1 : value, len];
}

const uint = (b: Buffer, at: number, n: number) => {
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 256 + (b[at + i] as number);
  return v;
};

function webm(b: Buffer): number | null {
  let scale = 1_000_000;
  let declared = 0;
  let cluster = 0;
  let latest = 0;
  let audio = false;
  let blocks = 0;
  for (let at = 0; at < b.length; ) {
    const id = vint(b, at, true);
    if (!id) break;
    const size = vint(b, at + id[1], false);
    if (!size) break;
    const body = at + id[1] + size[1];
    if (MASTERS.has(id[0])) {
      at = body; // walk into it (its size may be "unknown": a recorder writes as it goes)
      continue;
    }
    const n = size[0];
    if (n < 0) return null;
    const whole = body + n <= b.length;
    if (id[0] === 0x83 && whole) {
      if (b[body] === 1) return null; // a video track
      audio ||= b[body] === 2;
    } else if (id[0] === 0x2ad7b1 && whole && n <= 6) scale = uint(b, body, n);
    else if (id[0] === 0x4489 && whole && (n === 4 || n === 8))
      declared = n === 4 ? b.readFloatBE(body) : b.readDoubleBE(body);
    else if (id[0] === 0xe7 && whole && n <= 6) cluster = uint(b, body, n);
    else if (id[0] === 0xa3 || id[0] === 0xa1) {
      const track = vint(b, body, false);
      if (track && body + track[1] + 2 <= b.length) {
        blocks += 1;
        latest = Math.max(latest, cluster + b.readInt16BE(body + track[1]));
      }
    }
    at = body + n;
  }
  const units = Math.max(declared, latest);
  if (!audio || (blocks === 0 && declared <= 0) || !Number.isFinite(units)) return null;
  return (units * scale) / 1_000_000;
}

// ------------------------------------------------------------------ MP4 / M4A
interface Box {
  type: string;
  from: number;
  to: number;
}
function boxes(b: Buffer, from: number, to: number): Box[] {
  const out: Box[] = [];
  for (let at = from; at + 8 <= to && out.length < 100_000; ) {
    let size = b.readUInt32BE(at);
    let head = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(b.readBigUInt64BE(at + 8));
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head) break;
    out.push({
      type: b.toString('latin1', at + 4, at + 8),
      from: at + head,
      to: Math.min(at + size, to),
    });
    at += size;
  }
  return out;
}

function mp4(b: Buffer): number | null {
  const top = boxes(b, 0, b.length);
  const moov = top.find((x) => x.type === 'moov');
  if (!moov) return null;
  const children = (x: Box, type: string) => boxes(b, x.from, x.to).filter((c) => c.type === type);
  const path = (x: Box, ...types: string[]): Box | undefined =>
    types.reduce<Box | undefined>((box, t) => (box ? children(box, t)[0] : undefined), x);
  const u32 = (at: number) => (at + 4 <= b.length ? b.readUInt32BE(at) : 0);
  /** mvhd and mdhd share their layout: [timescale, duration] */
  const header = (x: Box | undefined): [number, number] => {
    if (!x || x.from + 32 > b.length) return [0, 0];
    if (b[x.from] === 1) return [u32(x.from + 20), Number(b.readBigUInt64BE(x.from + 24))];
    return [u32(x.from + 12), u32(x.from + 16)];
  };
  let audioScale = 0;
  let audioTracks = 0;
  for (const trak of children(moov, 'trak')) {
    const hdlr = path(trak, 'mdia', 'hdlr');
    const kind = hdlr ? b.toString('latin1', hdlr.from + 8, hdlr.from + 12) : '';
    if (kind === 'vide') return null;
    if (kind === 'soun') {
      audioTracks += 1;
      audioScale = header(path(trak, 'mdia', 'mdhd'))[0];
    }
  }
  if (audioTracks !== 1 || audioScale <= 0) return null;
  const [scale, duration] = header(children(moov, 'mvhd')[0]);
  const whole = scale > 0 && duration > 0 && duration < 0xffffffff ? (duration * 1000) / scale : 0;

  // fragmented: the movie header says 0, the time is in the fragments
  const trex = path(moov, 'mvex', 'trex');
  const trexDuration = trex ? u32(trex.from + 12) : 0;
  let end = 0;
  let clock = 0;
  for (const moof of top.filter((x) => x.type === 'moof')) {
    for (const traf of children(moof, 'traf')) {
      const tfhd = children(traf, 'tfhd')[0];
      let sample = trexDuration;
      if (tfhd) {
        const flags = u32(tfhd.from) & 0xffffff;
        let at = tfhd.from + 8;
        if (flags & 0x01) at += 8;
        if (flags & 0x02) at += 4;
        if (flags & 0x08) sample = u32(at);
      }
      const tfdt = children(traf, 'tfdt')[0];
      if (tfdt)
        clock = b[tfdt.from] === 1 ? Number(b.readBigUInt64BE(tfdt.from + 4)) : u32(tfdt.from + 4);
      for (const trun of children(traf, 'trun')) {
        const flags = u32(trun.from) & 0xffffff;
        const count = u32(trun.from + 4);
        let at = trun.from + 8 + (flags & 0x01 ? 4 : 0) + (flags & 0x04 ? 4 : 0);
        const each = [0x100, 0x200, 0x400, 0x800].filter((f) => flags & f).length * 4;
        if (!(flags & 0x100)) clock += count * sample;
        else for (let i = 0; i < count && at + 4 <= trun.to; i++, at += each) clock += u32(at);
      }
      end = Math.max(end, clock);
    }
  }
  const ms = Math.max(whole, (end * 1000) / audioScale);
  return ms > 0 ? ms : null;
}

/** What the bytes are, or null when they are not one of the accepted audio files. */
export function probeAudio(b: Buffer): AudioInfo | null {
  if (b.length < 16) return null;
  let mime: AudioMime;
  let read: (x: Buffer) => number | null;
  if (tag(b, 0, 'RIFF') && tag(b, 8, 'WAVE')) [mime, read] = ['audio/wav', wav];
  else if (tag(b, 0, 'OggS')) [mime, read] = ['audio/ogg', ogg];
  else if (b.readUInt32BE(0) === 0x1a45dfa3) [mime, read] = ['audio/webm', webm];
  else if (tag(b, 4, 'ftyp')) [mime, read] = ['audio/mp4', mp4];
  else if (tag(b, 0, 'ID3') || (b[0] === 0xff && ((b[1] as number) & 0xe0) === 0xe0))
    [mime, read] = ['audio/mpeg', mp3];
  else return null;
  try {
    const ms = read(b);
    return ms !== null && Number.isFinite(ms) && ms > 0
      ? { mime, durationMs: Math.round(ms) }
      : null;
  } catch {
    return null; // a truncated or forged structure read past its end
  }
}
