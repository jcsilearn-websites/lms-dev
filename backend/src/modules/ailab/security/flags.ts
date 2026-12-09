import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Rng } from '../seeded/prng';
import type { GeneratedFile } from '../seeded/types';

// "Capture the Flag (offline)" (Security Lab, ADR 0035): four puzzles, each solved on the learner's own machine from a downloadable file.
// The flag is  JCS{ + 16 hex characters of HMAC-SHA256(AILAB_SEED_SECRET, tenant|member|challenge|puzzle) + }  and every puzzle file is
// generated so that it contains THAT member's flag: sharing a flag with a classmate is useless. The flag is never stored; a guess is
// compared in constant time with the recomputed flag. Only encodings and a weak hash are used (all of it is the classic "why this is not
// protection" teaching material); nothing here attacks anything.
// ANY change to the generators or the word list must raise FLAGS_VERSION.

export const FLAGS_KEY = 'offline-ctf';
export const FLAGS_VERSION = 1;
export const FLAG_WRONG_LIMIT = 10;
export const FLAG_LOCK_MINUTES = 15;

export const PUZZLES = [
  {
    id: 'shift',
    title: 'The shifted note',
    description:
      'A note was written with a shift cipher: every letter was moved the same number of places along the alphabet. Digits and punctuation were left alone. Work out the shift and read the flag.',
    files: ['shift.txt'],
  },
  {
    id: 'layers',
    title: 'Layers',
    description:
      'This text was encoded more than once, in more than one way. Peel the layers off one at a time (the flag starts with JCS{ when you are done).',
    files: ['layers.txt'],
  },
  {
    id: 'xor',
    title: 'One byte',
    description:
      'The flag was combined with a single secret byte (XOR) and written as hexadecimal. There are only 255 possible bytes.',
    files: ['xor.hex'],
  },
  {
    id: 'md5',
    title: 'The weak vault',
    description:
      'The vault password was stored as an unsalted MD5 hash, and a word list is included. Find the password, then use it as the file says to open the flag. This is why fast, unsalted hashes are not password protection.',
    files: ['vault.txt', 'wordlist.txt'],
  },
] as const;
export type PuzzleId = (typeof PUZZLES)[number]['id'];
export const PUZZLE_IDS: readonly string[] = PUZZLES.map((p) => p.id);

export function flagOf(
  secret: string,
  tenantId: string,
  memberId: string,
  challenge: string,
  puzzle: string,
): string {
  const mac = createHmac('sha256', secret)
    .update(`${tenantId}|${memberId}|${challenge}|${puzzle}`)
    .digest('hex');
  return `JCS{${mac.slice(0, 16)}}`;
}

/** constant-time: both sides are hashed to the same length first, so neither the length nor the first wrong byte shows in the time */
export function flagMatches(expected: string, given: string): boolean {
  const a = createHash('sha256').update(expected, 'utf8').digest();
  const b = createHash('sha256').update(given.trim(), 'utf8').digest();
  return timingSafeEqual(a, b);
}

// 200 common, lower-case English words (the same list for everyone; the vault password is one of them)
export const WORDLIST: readonly string[] = (
  'about above access account action active actor adapter address advice after again agent air alarm album alert allow alpha always amount ' +
  'angle animal answer apple april arrow artist asset attack autumn avenue badge baker balance banana banner basket battery beach bell ' +
  'berry bicycle black blanket blue board bottle branch bridge bright brother bubble budget butter button cable camera candle carbon ' +
  'card carpet castle cave chair chalk change cheese cherry circle city clock cloud coast coffee color comet copper corner cotton ' +
  'country cradle crystal curtain dance dark dawn delta desert diamond dinner doctor dolphin dragon dream drum eagle earth echo ' +
  'engine evening falcon family farmer feather ferry field flower forest friend garden garlic ginger glass globe golden grape green ' +
  'guitar hammer harbor hazel honey horizon island jacket jungle kettle kitchen ladder lantern lemon letter library light linen ' +
  'magnet maple marble meadow melon mirror monkey moon mountain muffin needle night ocean olive orange orchard paper pencil pepper ' +
  'piano pillow planet pocket purple rabbit rainbow river rocket school shadow silver spring summer sunset tiger window winter ' +
  'anchor basin cactus daisy ember fabric glacier harvest ivory jewel kernel lagoon marsh nectar orbit pebble quartz ridge saddle thunder ' +
  'umbrella valley walnut yarn zebra breeze canyon velvet'
)
  .split(' ')
  .slice(0, 200);

const asHex = (b: Buffer): string => b.toString('hex');

function caesar(text: string, k: number): string {
  return text.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + k) % 26) + base);
  });
}

/** the files of ONE member: each contains that member's flag in the form its puzzle describes */
export function flagFiles(
  secret: string,
  tenantId: string,
  memberId: string,
  challenge: string,
  rng: Rng,
): GeneratedFile[] {
  const f = (puzzle: PuzzleId): string => flagOf(secret, tenantId, memberId, challenge, puzzle);
  const file = (name: string, text: string): GeneratedFile => ({
    name,
    contentType: 'text/plain; charset=utf-8',
    content: Buffer.from(text, 'utf8'),
  });

  // 1. shift
  const shift = rng.fork('shift').range(3, 23);
  const note = `Field note 14. The keeper wrote the flag down before leaving: ${f('shift')}. Do not share this note.`;
  const shifted = caesar(note, shift);

  // 2. layers: two or three of hex / base64, in a seeded order, applied to the flag
  const lr = rng.fork('layers');
  let layered = f('layers');
  const steps = lr.range(2, 3);
  const kinds: string[] = [];
  for (let i = 0; i < steps; i++) {
    // never two hex layers in a row: they would look like one long hex string
    const kind = i > 0 && kinds[i - 1] === 'hex' ? 'b64' : lr.pick(['hex', 'b64']);
    kinds.push(kind);
    layered =
      kind === 'hex'
        ? asHex(Buffer.from(layered, 'utf8'))
        : Buffer.from(layered, 'utf8').toString('base64');
  }

  // 3. one byte XOR
  const key = rng.fork('xor').range(1, 255);
  const xored = asHex(Buffer.from(Buffer.from(f('xor'), 'utf8').map((b) => b ^ key)));

  // 4. the weak vault: MD5 of a common word, the flag sealed with that word as a repeating XOR key
  const word = rng.fork('md5').pick(WORDLIST);
  const md5 = createHash('md5').update(word, 'utf8').digest('hex');
  const kb = Buffer.from(word, 'utf8');
  const sealed = asHex(
    Buffer.from(Buffer.from(f('md5'), 'utf8').map((b, i) => b ^ (kb[i % kb.length] as number))),
  );
  const vault = `vault password (MD5): ${md5}\nsealed flag (hex): ${sealed}\nhow it was sealed: each byte of the flag was XORed with the next byte of the vault password, repeating the password as often as needed\n`;

  return [
    file('shift.txt', `${shifted}\n`),
    file('layers.txt', `${layered}\n`),
    file('xor.hex', `${xored}\n`),
    file('vault.txt', vault),
    file('wordlist.txt', `${WORDLIST.join('\n')}\n`),
  ];
}
