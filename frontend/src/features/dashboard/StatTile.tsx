import { Link } from '@tanstack/react-router';
import { Icon } from '../../shared/ui/icon';
import { Skeleton } from '../../shared/ui/states';
import { cn } from '../../shared/utils/cn';

/** One number with its meaning, optionally a way to act on it. `value` undefined = still loading; null = could not be read. */
export function StatTile({
  icon,
  label,
  value,
  hint,
  to,
  attention = false,
}: {
  icon: string;
  label: string;
  value: number | string | null | undefined;
  hint?: string | undefined;
  to?: string | undefined;
  /** something waits for the person (marked by the icon colour and the words, never by colour alone) */
  attention?: boolean;
}) {
  const body = (
    <>
      <span
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
          attention ? 'bg-warning/10 text-warning' : 'bg-primary-soft text-primary',
        )}
      >
        <Icon icon={icon} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm text-muted-foreground">{label}</span>
        {value === undefined ? (
          <Skeleton className="mt-1 h-7 w-14" />
        ) : (
          <span className="block font-display text-2xl font-bold tabular-nums">{value ?? '—'}</span>
        )}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </>
  );
  const box = 'card flex h-full items-start gap-3 p-4';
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
