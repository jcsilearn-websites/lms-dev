// A ring for a 0-100 score, hand-written SVG in the design tokens. The text next to it says the same, so the picture is never the only carrier.
export function ProgressRing({ score, label }: { score: number | null; label: string }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={label} className="size-16 shrink-0">
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-border" />
      <circle
        cx="32"
        cy="32"
        r={r}
        fill="none"
        strokeWidth="6"
        strokeLinecap="round"
        className="stroke-primary"
        strokeDasharray={`${(pct / 100) * c} ${c}`}
        transform="rotate(-90 32 32)"
      />
      <text
        x="32"
        y="37"
        textAnchor="middle"
        fontSize="16"
        fontWeight="600"
        className="fill-foreground"
      >
        {score === null ? '–' : score}
      </text>
    </svg>
  );
}
