import qrcode from 'qrcode-generator';

// A certificate as a PDF, written by hand like the ZIP and XLSX writers (core/zip.ts, core/xlsx.ts): one A4 landscape page, the standard fonts
// Helvetica / Helvetica-Bold (no embedding), the verification link and its QR code drawn as filled squares. The bytes are DETERMINISTIC (no
// creation date, no random ids): making the PDF again gives the same file and the same SHA-256.
// Limit, stated: the standard fonts hold Latin-1 only; a character outside it is printed as "?" (the verification page shows the exact name).
// Embedding a font is in docs/post-launch.md.

export interface CertificateFacts {
  college: string;
  holder: string;
  program: string;
  level: string;
  /** e.g. "12 March 2027", already formatted in the college's time zone */
  issuedOn: string;
  percent: number | null;
  code: string;
  verifyUrl: string;
}

const W = 842;
const H = 595;

// advance widths of Helvetica (per 1000 em) for 32..126
const HELV =
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'
    .split(' ')
    .map(Number);

/** printable text: characters outside Latin-1 become "?" */
const printable = (s: string): string => {
  let out = '';
  for (const ch of s.normalize('NFC')) {
    const c = ch.codePointAt(0) as number;
    out += (c >= 32 && c <= 126) || (c >= 160 && c <= 255) ? ch : '?';
  }
  return out;
};

const widthOf = (s: string, size: number, bold: boolean): number => {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) as number;
    w += c >= 32 && c <= 126 ? (HELV[c - 32] as number) : 556;
  }
  return (w / 1000) * size * (bold ? 1.06 : 1);
};

const esc = (s: string): string => {
  let out = '';
  for (const ch of printable(s)) {
    const c = ch.codePointAt(0) as number;
    if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else if (c > 126) out += `\\${c.toString(8).padStart(3, '0')}`;
    else out += ch;
  }
  return out;
};

const num = (n: number): string => (Math.round(n * 100) / 100).toString();

/** shrinks the size until the text fits `max` points */
const shrinkToFit = (s: string, size: number, bold: boolean, max: number): number => {
  let z = size;
  while (z > 8 && widthOf(printable(s), z, bold) > max) z -= 1;
  return z;
};

export function renderCertificatePdf(f: CertificateFacts): Buffer {
  const ops: string[] = [];
  const text = (
    s: string,
    y: number,
    size: number,
    bold: boolean,
    x?: number,
    rgb = '0.09 0.12 0.27',
  ) => {
    const sz = x === undefined ? shrinkToFit(s, size, bold, W - 140) : size;
    const px = x ?? (W - widthOf(printable(s), sz, bold)) / 2;
    ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${num(sz)} Tf ${rgb} rg ${num(px)} ${num(y)} Td (${esc(s)}) Tj ET`,
    );
  };

  // frame
  ops.push('0.09 0.12 0.27 RG 3 w 30 30 782 535 re S');
  ops.push('0.95 0.62 0.1 RG 1 w 38 38 766 519 re S');

  text(f.college, 505, 22, true);
  text('CERTIFICATE OF COMPLETION', 455, 30, true);
  text('This is to certify that', 410, 14, false, undefined, '0.3 0.3 0.3');
  text(f.holder, 360, 34, true);
  text('has successfully completed the program', 320, 14, false, undefined, '0.3 0.3 0.3');
  text(f.program, 280, 24, true);
  text(`Level achieved: ${f.level}`, 240, 18, true, undefined, '0.2 0.25 0.55');
  if (f.percent !== null)
    text(`Overall result: ${f.percent}%`, 214, 13, false, undefined, '0.3 0.3 0.3');
  text(`Issued on ${f.issuedOn}`, 180, 13, false, undefined, '0.3 0.3 0.3');

  // verification block, bottom left; QR bottom right
  text('Certificate number', 120, 10, false, 60, '0.4 0.4 0.4');
  text(f.code, 100, 16, true, 60);
  text('Verify this certificate at', 78, 10, false, 60, '0.4 0.4 0.4');
  const urlSize = shrinkToFit(f.verifyUrl, 9, false, 520);
  text(f.verifyUrl, 64, urlSize, false, 60, '0.2 0.25 0.55');

  const qr = qrcode(0, 'M');
  qr.addData(f.verifyUrl, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const cell = 3;
  const quiet = 4 * cell;
  const size = n * cell;
  const ox = W - 60 - size;
  const oy = 60;
  ops.push(
    '1 1 1 rg',
    `${num(ox - quiet)} ${num(oy - quiet)} ${num(size + 2 * quiet)} ${num(size + 2 * quiet)} re f`,
    '0 0 0 rg',
  );
  const rects: string[] = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c))
        rects.push(`${num(ox + c * cell)} ${num(oy + (n - 1 - r) * cell)} ${cell} ${cell} re`);
  ops.push(`${rects.join(' ')} f`);

  const content = ops.join('\n');
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    `<< /Title (Certificate ${f.code}) /Producer (JCS iLearn) >>`,
  ];
  let out = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${off.toString().padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
