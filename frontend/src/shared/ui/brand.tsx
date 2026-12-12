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
