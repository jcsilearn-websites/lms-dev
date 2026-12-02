import { cn } from '../utils/cn';

// The JCS iLearn logo and mark (public/brand), and what stands for a college. The theme-dependent files are chosen in the
// style sheet (.brand-logo / .brand-mark in index.css), so only the picture of the current theme is downloaded.

export function ProductLogo({ className }: { className?: string }) {
  return <span role="img" aria-label="JCS iLearn" className={cn('brand-logo', className)} />;
}

/** The gear-and-checkmark mark alone: decorative. */
export function ProductMark({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('brand-mark', className)} />;
}

const SKIP = new Set(['of', 'the', 'and', 'for', 'at', '&']);

/** "Nilgiri College of Engineering (Demo)" -> "NC". */
export function initials(name: string): string {
  const words = name
    .replace(/\(.*?\)/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !SKIP.has(w.toLowerCase()));
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

/** A college's tile: its initials on its accent colour (colleges have a name and a colour; there is no logo upload yet). */
export function CollegeMark({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary font-display text-sm font-bold text-primary-foreground shadow-card',
        className,
      )}
    >
      {initials(name) || '·'}
    </span>
  );
}

/** The small line on every college page. */
export function PoweredBy({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        'flex items-center justify-center gap-1.5 text-xs text-muted-foreground',
        className,
      )}
    >
      <ProductMark className="h-4 w-4" />
      powered by JCS iLearn
    </p>
  );
}
