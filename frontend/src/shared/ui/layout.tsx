import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string | undefined;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold sm:text-[1.75rem]">{title}</h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';
// soft tints on the card surface; the text colours pass AA on them
const TONES: Record<Tone, string> = {
  neutral: 'border-border bg-muted text-foreground',
  success: 'border-success/35 bg-success/5 text-success',
  warning: 'border-warning/35 bg-warning/5 text-warning',
  danger: 'border-danger/35 bg-danger/5 text-danger',
  info: 'border-info/35 bg-info/5 text-info',
};

/** A status label. The text carries the meaning; colour is only a hint (never colour alone). */
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        TONES[tone],
      )}
    >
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
      {title && <h2 className="mb-3 text-lg font-semibold">{title}</h2>}
      {children}
    </section>
  );
}
