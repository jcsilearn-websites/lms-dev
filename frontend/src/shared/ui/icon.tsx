import { cn } from '../utils/cn';

// ONE icon component. `icon` is the raw SVG of a Phosphor icon (shared/ui/icons.ts); the path data is drawn as our own inline
// <svg>, in the text colour. Decorative by default (aria-hidden); give a `label` when the icon alone carries meaning.

export type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'tile';

const SIZES: Record<IconSize, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-6 w-6',
  xl: 'h-10 w-10',
  // on its own soft square (the kind of an item in a list)
  tile: 'h-9 w-9 rounded-md bg-primary-soft p-2 text-primary',
};

const PATH = / d="([^"]+)"/g;
const drawn = new Map<string, string>();

function pathOf(icon: string): string {
  let d = drawn.get(icon);
  if (d === undefined) {
    d = Array.from(icon.matchAll(PATH), (m) => m[1]).join(' ');
    drawn.set(icon, d);
  }
  return d;
}

export function Icon({
  icon,
  size = 'md',
  label,
  className,
}: {
  icon: string;
  size?: IconSize;
  label?: string;
  className?: string;
}) {
  const d = pathOf(icon);
  return (
    <svg
      viewBox="0 0 256 256"
      fill="currentColor"
      focusable="false"
      className={cn('shrink-0', SIZES[size], className)}
      role={label ? 'img' : undefined}
      aria-hidden={label ? undefined : true}
      aria-label={label}
    >
      <path d={d} />
    </svg>
  );
}
