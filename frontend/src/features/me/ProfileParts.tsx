import type { ProfileCompleteness } from '@lms/backend/contracts';
import type { ReactNode } from 'react';
import { Icon } from '../../shared/ui/icon';
import { WarningCircleIcon } from '../../shared/ui/icons';
import { Badge } from '../../shared/ui/layout';

/** How complete a profile is: the bar with its figure, and the REQUIRED fields still missing named (amber: they need action). */
export function CompletenessMeter({
  c,
  label = 'Profile completeness',
}: {
  c: ProfileCompleteness;
  label?: string;
}) {
  const tone =
    c.requiredMissing.length > 0 ? 'bg-warning' : c.percent >= 100 ? 'bg-success' : 'bg-primary';
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold">{label}</span>
        <span className="tabular-nums font-semibold">{c.percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={c.percent}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${c.percent}%` }} />
      </div>
      {c.requiredMissing.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-warning">
          <Icon icon={WarningCircleIcon} size="sm" />
          <span className="font-semibold">Required and missing:</span>
          {c.requiredMissing.map((m) => (
            <Badge key={m} tone="warning">
              {m}
            </Badge>
          ))}
        </p>
      )}
    </div>
  );
}

/** Label / value rows. An empty value reads "Not provided", so a gap is visible and not mistaken for a layout fault. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {k}
          </dt>
          <dd className="mt-0.5 break-words">
            {v === null || v === undefined || v === '' ? (
              <span className="text-muted-foreground">Not provided</span>
            ) : (
              v
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A link the member gave, shown as its host and opened in a new tab without leaking the page. */
export function ExternalLink({ href }: { href: string | null }) {
  if (!href) return null;
  let host = href;
  try {
    host = new URL(href).host + new URL(href).pathname.replace(/\/$/, '');
  } catch {
    // shown as written
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="text-primary underline"
    >
      {host}
    </a>
  );
}
