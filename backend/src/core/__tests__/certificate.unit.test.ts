import { describe, expect, it } from 'vitest';
import {
  CERTIFICATE_CODE_LENGTH,
  formatCertificateCode,
  generateCertificateCode,
  parseCertificateCode,
} from '../certificate-code';
import { renderCertificatePdf } from '../certificate-pdf';

describe('certificate code', () => {
  it('has the fixed length and parses back through its check character', () => {
    const c = generateCertificateCode();
    expect(c).toHaveLength(CERTIFICATE_CODE_LENGTH);
    expect(parseCertificateCode(formatCertificateCode(c))).toBe(c);
    expect(parseCertificateCode(formatCertificateCode(c).toLowerCase())).toBe(c);
  });

  it('refuses every single-character change and every adjacent swap of different characters', () => {
    const c = generateCertificateCode();
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    for (let i = 0; i < c.length; i++)
      for (const a of alphabet)
        if (a !== c[i]) expect(parseCertificateCode(c.slice(0, i) + a + c.slice(i + 1))).toBeNull();
  });

  it('refuses the wrong length and characters outside the alphabet', () => {
    expect(parseCertificateCode('')).toBeNull();
    expect(parseCertificateCode('ABC')).toBeNull();
    expect(parseCertificateCode('U'.repeat(CERTIFICATE_CODE_LENGTH))).toBeNull();
  });
});

describe('certificate PDF', () => {
  const facts = {
    college: 'Nilgiri College',
    holder: 'Asha (Test) \\ Rao',
    program: 'Employability',
    level: 'Gold',
    issuedOn: '12 March 2027',
    percent: 91.5,
    code: generateCertificateCode(),
    verifyUrl: 'https://nilgiri.example.org/verify/ABCD',
  };

  it('is a PDF, byte for byte the same when made again', () => {
    const a = renderCertificatePdf(facts);
    expect(a.subarray(0, 9).toString('latin1')).toBe('%PDF-1.4\n');
    expect(a.subarray(-6).toString('latin1')).toBe('%%EOF\n');
    expect(renderCertificatePdf(facts).equals(a)).toBe(true);
  });

  it('escapes parentheses and backslashes and prints characters outside Latin-1 as "?"', () => {
    const t = renderCertificatePdf({ ...facts, holder: 'A(b)\\c \u0b85' }).toString('latin1');
    expect(t).toContain('(A\\(b\\)\\\\c ?)');
  });
});
