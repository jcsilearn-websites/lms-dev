import { Link } from '@tanstack/react-router';
import type { Tone } from '../../shared/ui/layout';
import { Skeleton } from '../../shared/ui/states';

const CAPTION: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
};
/**
 * One figure: a small-caps label, the number in the serif face and one caption line. `value` undefined = still loading; null = could
 * not be read. `tone` colours the caption by meaning (see shared/ui/status).
 */
export function StatTile({
  label,
  value,
  hint,
  to,
  attention = false,
  tone,
}: {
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
      <span className="caps block">{label}</span>
      {value === undefined ? (
        <Skeleton className="mt-2 h-8 w-16" />
      ) : (
        <span className="mt-1 block font-display text-[2rem] font-semibold leading-9 text-navy-deep">
          {value ?? '—'}
        </span>
      )}
      {hint && <span className={`mt-1 block text-[0.8125rem] ${CAPTION[t]}`}>{hint}</span>}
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
