import { randomBytes } from 'node:crypto';

// The public number of a certificate: 16 random characters of the Crockford base32 alphabet (80 bits, from the system's secure random
// source) + one check character (Luhn mod 32), written `XXXX-XXXX-XXXX-XXXX-C`. 80 bits cannot be enumerated; the check character turns a
// typo into "not a certificate number" before any lookup. It is NOT a secret and carries nothing: possession of the number is what lets a
// third party check one certificate (ADR 0028).

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const N = ALPHABET.length; // 32
export const CERTIFICATE_CODE_LENGTH = 17;

const addend = (cp: number, factor: number): number => {
  const a = cp * factor;
  return Math.floor(a / N) + (a % N);
};

/** The check character of `body` (Luhn mod N: doubles every second character from the right). */
export function checkCharacter(body: string): string {
  let factor = 2;
  let sum = 0;
  for (let i = body.length - 1; i >= 0; i--) {
    const cp = ALPHABET.indexOf(body[i] as string);
    if (cp < 0) throw new Error('character outside the alphabet');
    sum += addend(cp, factor);
    factor = factor === 2 ? 1 : 2;
  }
  return ALPHABET[(N - (sum % N)) % N] as string;
}

/** A new number, 17 characters without separators. */
export function generateCertificateCode(random: (n: number) => Buffer = randomBytes): string {
  const bytes = random(10); // 80 bits = 16 groups of 5
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let body = '';
  for (let i = 15; i >= 0; i--) body += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return body + checkCharacter(body);
}

/** The text a person reads and types: groups of four. */
export function formatCertificateCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}-${code.slice(12, 16)}-${code.slice(16)}`;
}

/**
 * What a person typed, made canonical: upper case, no spaces or dashes, the look-alikes O -> 0, I and L -> 1. Returns null for anything
 * that is not a number with a correct check character (wrong length, a character outside the alphabet, a typo).
 */
export function parseCertificateCode(input: string): string | null {
  if (input.length > 64) return null;
  const s = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== CERTIFICATE_CODE_LENGTH) return null;
  for (const ch of s) if (!ALPHABET.includes(ch)) return null;
  return checkCharacter(s.slice(0, 16)) === s[16] ? s : null;
}
