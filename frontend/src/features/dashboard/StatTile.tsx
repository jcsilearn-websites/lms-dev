import { Link } from '@tanstack/react-router';
import { Icon } from '../../shared/ui/icon';
import type { Tone } from '../../shared/ui/layout';
import { Skeleton } from '../../shared/ui/states';
import { cn } from '../../shared/utils/cn';

const CAPTION: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
};
const TILE: Record<Tone, string> = {
  neutral: 'bg-primary-soft text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
  info: 'bg-info/10 text-info',
};

/**
 * A KPI card: muted label and a small icon tile on top, the number (always neutral: the caption carries the colour), and one caption line.
 * `value` undefined = still loading; null = could not be read. `tone` colours the caption and the tile by meaning (see shared/ui/status).
 */
export function StatTile({
  icon,
  label,
  value,
  hint,
  to,
  attention = false,
  tone,
}: {
  icon: string;
  label: string;
  value: number | string | null | undefined;
  hint?: string | undefined;
  to?: string | undefined;
  /** something waits for the person (the same as tone="warning") */
  attention?: boolean;
  tone?: Tone | undefined;
}) {
  const t: Tone = tone ?? (attention ? 'warning' : 'neutral');
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span
          className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', TILE[t])}
        >
          <Icon icon={icon} size="sm" />
        </span>
      </span>
      {value === undefined ? (
        <Skeleton className="mt-2 h-8 w-16" />
      ) : (
        <span className="mt-1 block font-display text-[1.75rem] font-bold leading-8 tabular-nums">
          {value ?? '—'}
        </span>
      )}
      {hint && <span className={cn('mt-1 block text-xs font-medium', CAPTION[t])}>{hint}</span>}
    </>
  );
  const box = 'card block h-full min-h-24 p-4';
  return (
    <li>
      {to ? (
        <Link to={to as '/'} className={box}>
          {body}
        </Link>
      ) : (
        <div className={box}>{body}</div>
      )}
    </li>
  );
}
