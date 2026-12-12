import { useState } from 'react';
import { cn } from '../utils/cn';

// A person is always a circle: their photo when they have one, else a flat, faceless head-and-shoulders figure on a pale-blue disc
// (original artwork, three variants by who they are). Never initials in a square. If the photo cannot be loaded the figure is shown.

export type AvatarVariant = 'staff' | 'faculty' | 'learner';
export type AvatarSize = 24 | 32 | 40 | 64 | 96;

const SIZE: Record<AvatarSize, string> = {
  24: 'h-6 w-6',
  32: 'h-8 w-8',
  40: 'h-10 w-10',
  64: 'h-16 w-16',
  96: 'h-24 w-24',
};

/** The variant from the role label the shell shows ("Institution administrator", "Teaching staff", "Learner"). */
export function avatarVariantOf(roleLabel: string): AvatarVariant {
  if (/administrator|staff member/i.test(roleLabel)) return 'staff';
  if (/teaching|faculty|instructor/i.test(roleLabel)) return 'faculty';
  return 'learner';
}

/** The default figure, drawn on a 96 x 96 disc. */
export function DefaultFigure({ variant }: { variant: AvatarVariant }) {
  return (
    <svg viewBox="0 0 96 96" className="h-full w-full" aria-hidden="true" focusable="false">
      <circle cx="48" cy="48" r="48" fill="#dbe7ff" />
      <path
        d="M17 96c0-19 13-30 31-30s31 11 31 30z"
        fill={variant === 'learner' ? '#6d93ea' : '#2f55c4'}
      />
      <rect x="42" y="52" width="12" height="16" rx="5" fill="#a9c1f5" />
      <circle cx="48" cy="38" r="16" fill="#8eacee" />
      {variant === 'learner' && (
        <>
          <path d="M37 68l11 14 11-14z" fill="#ffffff" />
          <path d="M37 68l-1 10 12 5zM59 68l1 10-12 5z" fill="#eaf1ff" />
        </>
      )}
      {variant === 'faculty' && (
        <>
          <path d="M39 67l9 15 9-15z" fill="#ffffff" />
          <path d="M33 70l15 26-6 0-12-20zM63 70L48 96h6l12-20z" fill="#1f3fa0" />
        </>
      )}
      {variant === 'staff' && (
        <>
          <path d="M39 67l9 15 9-15z" fill="#ffffff" />
          <path d="M33 70l15 26-6 0-12-20zM63 70L48 96h6l12-20z" fill="#1f3fa0" />
          <path d="M45.5 71h5l2.5 18-5 5-5-5z" fill="#0d0d7d" />
        </>
      )}
    </svg>
  );
}

export function Avatar({
  name,
  src,
  variant = 'learner',
  size = 40,
  decorative = false,
  className,
}: {
  name: string;
  /** the person's photo (a URL from the API), if they have one */
  src?: string | null | undefined;
  variant?: AvatarVariant;
  size?: AvatarSize;
  /** the name is printed beside it: no accessible name of its own */
  decorative?: boolean;
  className?: string;
}) {
  // the address that failed to load: a new photo (a new URL) gets a new chance
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showPhoto = !!src && failedSrc !== src;
  const box = cn(
    'inline-block shrink-0 overflow-hidden rounded-full bg-[#dbe7ff]',
    SIZE[size],
    className,
  );
  const inner = showPhoto ? (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      decoding="async"
      loading="lazy"
      onError={() => setFailedSrc(src ?? null)}
      className="h-full w-full object-cover"
    />
  ) : (
    <DefaultFigure variant={variant} />
  );
  return decorative ? (
    <span aria-hidden="true" className={box}>
      {inner}
    </span>
  ) : (
    <span role="img" aria-label={name} className={box}>
      {inner}
    </span>
  );
}
