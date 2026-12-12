import type { ReactNode } from 'react';
import { ApiError } from '../api/client';
import { describeError } from '../api/errors';
import { Button } from './button';
import { Icon } from './icon';
import { LockSimpleIcon, TrayIcon, WarningCircleIcon } from './icons';

/** Placeholder block with a fixed size, so the page does not shift when the data arrives. */
export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

/** A list/table skeleton: `rows` lines of fixed height. Announced once as "Loading". */
export function ListSkeleton({ rows = 6, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

/** Nothing to show yet: says so, says what would put something here, and offers the way to do it. */
export function EmptyState({
  title,
  description,
  action,
  icon = TrayIcon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: string;
}) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-surface px-6 py-8 text-center">
      <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
        <Icon icon={icon} size="lg" />
      </span>
      <p className="font-semibold">{title}</p>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** Error with a retry button. `error` is whatever the query threw. */
export function ErrorState({
  error,
  onRetry,
  title = 'Could not load this',
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  // a screen that cannot be shown at all (gone, or not yours) needs a way out
  const dead = error instanceof ApiError && (error.status === 404 || error.status === 403);
  // not allowed is an answer, not a failure: a calm card with the way out (Step 19), never the red "could not load"
  if (error instanceof ApiError && error.status === 403) {
    const labOff = error.code === 'ailab_disabled';
    return (
      <div role="status" className="card px-6 py-8 text-center">
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon icon={LockSimpleIcon} size="lg" />
        </span>
        <p className="font-semibold">
          {labOff
            ? 'The AI Skills Lab is switched off for this college'
            : 'This page is not available to your account'}
        </p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          {labOff
            ? 'An administrator can switch it on under Manage the AI lab.'
            : 'If you think it should be, ask your college administrator.'}
        </p>
        <div className="mt-4 flex justify-center">
          <a href="/" className="text-sm font-semibold text-primary underline">
            Go to the home page
          </a>
        </div>
      </div>
    );
  }
  return (
    <div role="alert" className="card border-danger/50 px-6 py-8 text-center">
      <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-danger/10 text-danger">
        <Icon icon={WarningCircleIcon} size="lg" />
      </span>
      <p className="font-semibold">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{describeError(error)}</p>
      {dead && (
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          It may have been removed, or your account may not have access to it.
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-4">
        {onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )}
        {dead && (
          <a href="/" className="text-sm font-semibold text-primary underline">
            Go to the home page
          </a>
        )}
      </div>
    </div>
  );
}
