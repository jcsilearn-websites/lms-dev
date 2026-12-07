import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AudioMime, probeAudio } from '../audio';

// Real files made by ffmpeg (the pinned build the video tests need), then hostile input. A missing ffmpeg fails loudly.
let dir = '';
const make = (name: string, args: string[], input = 'sine=frequency=440:duration=3') => {
  const out = join(dir, name);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', input, ...args, '-y', out]);
  return readFileSync(out);
};
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'lms-audio-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const cases: [string, AudioMime, string[]][] = [
  ['a.mp3', 'audio/mpeg', ['-c:a', 'libmp3lame']],
  ['a.wav', 'audio/wav', []],
  ['a.ogg', 'audio/ogg', ['-c:a', 'libopus']],
  ['v.ogg', 'audio/ogg', ['-c:a', 'libvorbis']],
  ['a.webm', 'audio/webm', ['-c:a', 'libopus']],
  ['a.m4a', 'audio/mp4', ['-c:a', 'aac']],
  // what Safari's recorder writes: fragments, no duration in the movie header
  [
    'f.m4a',
    'audio/mp4',
    [
      '-c:a',
      'aac',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof',
      '-frag_duration',
      '500000',
    ],
  ],
  // what Chrome's recorder writes: a stream, no duration and clusters of unknown size
  ['live.webm', 'audio/webm', ['-c:a', 'libopus', '-live', '1', '-f', 'webm']],
];

describe('probeAudio', () => {
  it.each(cases)('reads the type and length of %s', (name, mime, args) => {
    const info = probeAudio(make(name, args));
    expect(info?.mime).toBe(mime);
    expect(info?.durationMs).toBeGreaterThan(2800);
    expect(info?.durationMs).toBeLessThan(3200);
  });

  it.each([
    ['clip.mp4', ['-c:v', 'mpeg4', '-c:a', 'aac']],
    ['clip.webm', ['-c:v', 'libvpx', '-c:a', 'libopus']],
  ])('refuses %s: it has a picture track', (name, args) => {
    const out = join(dir, name);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=64x64:duration=1',
      '-f',
      'lavfi',
      '-i',
      'sine=duration=1',
      ...args,
      '-shortest',
      '-y',
      out,
    ]);
    expect(probeAudio(readFileSync(out))).toBeNull();
  });

  it('refuses what is not audio, whatever it calls itself', () => {
    for (const bytes of [
      Buffer.from('<html><script>alert(1)</script></html>'),
      Buffer.from('%PDF-1.7 ................'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(64).fill(0)]),
      Buffer.from(`RIFF....WAVE${'x'.repeat(40)}`),
      Buffer.from(`OggS${'\0'.repeat(60)}`),
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3, ...Array(64).fill(0)]),
      Buffer.from(`....ftypM4A ${'\0'.repeat(40)}`),
      Buffer.from(`ID3${'\0'.repeat(40)}`),
      Buffer.alloc(0),
    ])
      expect(probeAudio(bytes)).toBeNull();
  });

  it('never throws on truncated or damaged files', () => {
    for (const [name, , args] of cases) {
      const whole = make(`t-${name}`, args);
      for (let cut = 16; cut < whole.length; cut += Math.ceil(whole.length / 97)) {
        expect(() => probeAudio(whole.subarray(0, cut))).not.toThrow();
        const damaged = Buffer.from(whole);
        damaged[cut] = 0xff;
        damaged[cut - 1] = 0xff;
        expect(() => probeAudio(damaged)).not.toThrow();
      }
    }
  });
});
