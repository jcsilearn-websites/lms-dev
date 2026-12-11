// A course cover drawn from the course code alone: the same code always gives the same picture, nothing is fetched and nothing
// is stored. Flat colour and plain shapes only (no gradients, no photographs). The picture is decoration: it carries no
// information the card does not also say in text, so it is hidden from screen readers.

const PALETTE = [
  { base: '#14306b', shape: '#2f5bb7', accent: '#f5b335' },
  { base: '#1d4ed8', shape: '#4a74e8', accent: '#ffd36b' },
  { base: '#0f5c57', shape: '#2a857e', accent: '#f5b335' },
  { base: '#3b2f8f', shape: '#5e52b8', accent: '#ffd36b' },
  { base: '#27364f', shape: '#46597a', accent: '#f5b335' },
  { base: '#7a2e4f', shape: '#9d4a6f', accent: '#ffd36b' },
] as const;
const DOT_SLOTS = Array.from({ length: 28 }, (_, n) => n);
const PATTERNS = ['rings', 'bars', 'dots', 'steps', 'arcs'] as const;

/** FNV-1a: small, stable across browsers and builds. */
export function hashCode(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function coverOf(code: string) {
  const h = hashCode(code.trim().toUpperCase());
  return {
    colours: PALETTE[h % PALETTE.length] as (typeof PALETTE)[number],
    pattern: PATTERNS[
      Math.floor(h / PALETTE.length) % PATTERNS.length
    ] as (typeof PATTERNS)[number],
    shift: (h >>> 8) % 40,
  };
}

export function CourseCover({ code, className = '' }: { code: string; className?: string }) {
  const { colours: c, pattern, shift } = coverOf(code);
  return (
    <svg
      viewBox="0 0 320 120"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={className}
      data-pattern={pattern}
    >
      <rect width="320" height="120" fill={c.base} />
      {pattern === 'rings' && (
        <g fill="none" stroke={c.shape} strokeWidth="14">
          <circle cx={230 + shift} cy="40" r="70" />
          <circle cx={230 + shift} cy="40" r="38" />
        </g>
      )}
      {pattern === 'bars' && (
        <g fill={c.shape}>
          {[0, 1, 2, 3, 4].map((n) => (
            <rect
              key={n}
              x={150 + n * 34 + shift / 2}
              y={-10}
              width="16"
              height="150"
              transform="rotate(18 240 60)"
            />
          ))}
        </g>
      )}
      {pattern === 'dots' && (
        <g fill={c.shape}>
          {DOT_SLOTS.map((n) => (
            <circle key={n} cx={170 + (n % 7) * 24} cy={20 + Math.floor(n / 7) * 26} r="5" />
          ))}
        </g>
      )}
      {pattern === 'steps' && (
        <g fill={c.shape}>
          <rect x={180 + shift} y="80" width="140" height="40" />
          <rect x={220 + shift} y="50" width="100" height="30" />
          <rect x={260 + shift} y="20" width="60" height="30" />
        </g>
      )}
      {pattern === 'arcs' && (
        <g fill="none" stroke={c.shape} strokeWidth="12">
          <path d={`M ${170 + shift} 130 A 80 80 0 0 1 ${330} 40`} />
          <path d={`M ${210 + shift} 130 A 50 50 0 0 1 ${330} 80`} />
        </g>
      )}
      <rect x="0" y="112" width="320" height="8" fill={c.accent} />
    </svg>
  );
}
