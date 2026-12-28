import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Icon } from '../../shared/ui/icon';
import { BellIcon } from '../../shared/ui/icons';
import { ErrorState, Skeleton } from '../../shared/ui/states';
import { listNotifications, notificationKeys } from '../notifications/notifications.api';
import { notificationText } from '../notifications/notificationText';

/** The newest notifications, on the home page. */
export function LatestNotifications({ title = 'Latest news for you' }: { title?: string }) {
  const q = useQuery({
    queryKey: [...notificationKeys.latest, 'home'],
    queryFn: ({ signal }) => listNotifications(false, { limit: 4 }, signal),
    staleTime: 60_000,
  });
  const items = q.data?.items ?? [];
  return (
    <section aria-labelledby="news" className="space-y-3">
      <h2 id="news" className="text-[1.3125rem] text-navy-deep">
        {title}
      </h2>
      {q.isLoading ? (
        <div role="status" aria-label="Loading your notifications">
          <Skeleton className="h-24 w-full" />
        </div>
      ) : q.isError ? (
        <ErrorState
          title="Could not load your notifications"
          error={q.error}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <div className="card">
          {items.length === 0 ? (
            <p className="flex items-center gap-3 p-4 text-sm text-muted-foreground">
              <Icon icon={BellIcon} />
              Nothing new. Reminders, released grades and course news appear here.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((n) => {
                const t = notificationText(n);
                return (
                  <li key={n.id} className="px-4 py-3 text-sm">
                    <p className={n.readAt ? '' : 'font-semibold'}>
                      {!n.readAt && <span className="sr-only">Unread: </span>}
                      {n.link ? (
                        <Link to={n.link as '/'} className="hover:underline">
                          {t.title}
                        </Link>
                      ) : (
                        t.title
                      )}
                    </p>
                    {t.detail && <p className="text-xs text-muted-foreground">{t.detail}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-border px-4">
            <Link
              to={'/notifications' as '/'}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline"
            >
              All notifications
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}
