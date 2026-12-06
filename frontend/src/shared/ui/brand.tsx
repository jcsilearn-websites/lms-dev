import { cn } from '../utils/cn';

// The JCS iLearn logo and mark (public/brand): THE ORIGINAL ARTWORK, never recoloured, tinted, inverted or filtered (docs/ui-review/login-v2/).
// On a light surface it stands as it is. On a dark one (a navy area, `.on-navy`, or the dark theme) the style sheet puts it on a small white
// rounded plate (`.logo-plate`): the markup is the same everywhere, only the plate appears. A real <img>, so a browser test can tell
// that the right file arrived.

/** The logo. Give it a height; the width follows. */
/** `small` (shown 28-40 px high): the 323 px file is already about twice its size, so no 2x file is fetched (50 KB saved on every app page). */
export function Logo({ className, small = false }: { className?: string; small?: boolean }) {
  return (
    <span className="logo-plate">
      <img
        src="/brand/jcs-ilearn.png"
        srcSet={small ? undefined : '/brand/jcs-ilearn.png 1x, /brand/jcs-ilearn@2x.png 2x'}
        alt="JCS iLearn"
        fetchPriority={small ? 'low' : undefined}
        decoding="async"
        width={323}
        height={56}
        className={cn('w-auto shrink-0', className)}
      />
    </span>
  );
}

/** The gear-and-checkmark mark alone (the collapsed sidebar, small places): decorative unless it is the only name. */
export function LogoMark({ className, label = false }: { className?: string; label?: boolean }) {
  return (
    <span className="logo-plate">
      <img
        src="/brand/mark.png"
        alt={label ? 'JCS iLearn' : ''}
        fetchPriority="low"
        decoding="async"
        width={48}
        height={48}
        className={cn('object-contain', className)}
      />
    </span>
  );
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
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-college font-display text-sm font-bold text-college-foreground shadow-card',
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
      <LogoMark className="h-4 w-4" />
      powered by JCS iLearn
    </p>
  );
}
