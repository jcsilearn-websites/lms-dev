import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

/** The head of a page: a small-caps label, the title in the serif face, one line under it, actions, and a navy rule. */
export function PageHeader({
  label,
  title,
  description,
  actions,
}: {
  label?: string | undefined;
  title: string;
  description?: string | undefined;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b-2 border-navy pb-3.5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {label && <p className="caps">{label}</p>}
        <h1 className="break-words text-[1.625rem] text-navy-deep sm:text-[2rem] sm:leading-[1.1]">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';
const TONES: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
};

/** A status as plain words in the ink of its meaning (no capsule). The text carries the meaning; colour is only a hint (never colour alone). */
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center text-[0.8125rem] font-semibold', TONES[tone])}>
      {children}
    </span>
  );
}

export function Card({
  title,
  children,
  className,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('card p-4 sm:p-6', className)}>
      {title && <h2 className="mb-3 text-[1.3125rem] text-navy-deep">{title}</h2>}
      {children}
    </section>
  );
}
