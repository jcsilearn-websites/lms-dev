import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Spinner } from './spinner';

type Variant = 'primary' | 'accent' | 'secondary' | 'danger' | 'danger-quiet' | 'ghost';

const VARIANTS: Record<Variant, string> = {
  // hover darkens the colour instead of using opacity: opacity lets the page show through and
  // lowered the contrast of white-on-blue below WCAG AA (4.31:1) in the hover state
  primary:
    'bg-primary text-primary-foreground shadow-card hover:bg-[color-mix(in_srgb,var(--primary),black_10%)]',
  // the yellow-orange: for the ONE main action of a screen, never for a row of buttons. Its text is dark navy
  accent: 'bg-accent text-accent-foreground shadow-card hover:bg-accent-hover',
  secondary: 'border border-input bg-surface text-foreground hover:bg-muted',
  danger:
    'bg-danger text-danger-foreground shadow-card hover:bg-[color-mix(in_srgb,var(--danger),black_10%)]',
  // for a delete that repeats on every row: the confirmation dialog carries the solid red button
  'danger-quiet': 'border border-input bg-surface text-danger hover:border-danger hover:bg-muted',
  ghost: 'text-foreground hover:bg-muted',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  children: ReactNode;
}

/** 44px minimum touch target on phones (WCAG 2.5.5 is AAA; we follow it for students on phones). */
export function Button({
  variant = 'primary',
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold active:translate-y-px disabled:opacity-60 disabled:shadow-none sm:min-h-10',
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}
