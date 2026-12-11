import { useQuery } from '@tanstack/react-query';
import * as i from '../../shared/ui/icons';
import { analyticsKeys, getActiveUsers } from '../analytics/analytics.api';
import { usePermissions } from '../auth/useMe';
import { getQueue, gradebookKeys } from '../gradebook/gradebook.api';
import { listMembers, memberKeys } from '../members/members.api';
import { erasureKeys, listErasureRequests } from '../privacy/privacy.erasure.api';
import { StatTile } from './StatTile';

/** "12", or "50+" when there is another page. undefined while loading, null when it could not be read. */
function counted<T>(
  q: { data: T | undefined; isError: boolean },
  count: (d: T) => { n: number; more?: boolean },
): string | null | undefined {
  if (q.isError) return null;
  if (!q.data) return undefined;
  const { n, more } = count(q.data);
  return `${n}${more ? '+' : ''}`;
}

/** The administrator's home: activity, and what is waiting for a decision. Each tile asks only if the person may see it. */
export function AdminSummary({ showActivity = true }: { showActivity?: boolean } = {}) {
  const { has } = usePermissions();
  const activity = useQuery({
    queryKey: analyticsKeys.activeUsers,
    queryFn: ({ signal }) => getActiveUsers(signal),
    enabled: has('report.view'),
    staleTime: 60_000,
  });
  const invited = useQuery({
    queryKey: [...memberKeys.list({ status: 'pending' }), 'home'],
    queryFn: ({ signal }) => listMembers({ status: 'pending' }, undefined, signal),
    enabled: has('member.read'),
    staleTime: 60_000,
  });
  const approvals = useQuery({
    queryKey: [...gradebookKeys.queue('submitted'), 'home'],
    queryFn: ({ signal }) => getQueue('submitted', undefined, signal),
    enabled: has('gradebook.approve'),
    staleTime: 60_000,
  });
  const erasures = useQuery({
    queryKey: [...erasureKeys.admin, 'home'],
    queryFn: ({ signal }) => listErasureRequests(signal),
    enabled: has('privacy.erasure.approve'),
    staleTime: 60_000,
  });

  const waiting = counted(approvals, (d) => ({ n: d.items.length, more: !!d.nextCursor }));
  const pending = counted(invited, (d) => ({ n: d.items.length, more: !!d.nextCursor }));
  const toDecide = counted(erasures, (d) => ({
    n: d.items.filter((x) => x.status === 'pending_approval').length,
  }));
  const busy = (v: string | null | undefined) => !!v && v !== '0';

  return (
    <>
      {showActivity && has('report.view') && (
        <section aria-labelledby="activity" className="space-y-3">
          <h2 id="activity" className="text-lg font-bold">
            Activity
          </h2>
          <ul className="grid gap-3 sm:grid-cols-3">
            <StatTile
              icon={i.TrendUpIcon}
              label="Active today"
              value={activity.isError ? null : activity.data?.dau}
              to="/college-dashboard"
            />
            <StatTile
              icon={i.CalendarCheckIcon}
              label="Active in the last 7 days"
              value={activity.isError ? null : activity.data?.wau}
              to="/college-dashboard"
            />
            <StatTile
              icon={i.UsersThreeIcon}
              label="Active in the last 30 days"
              value={activity.isError ? null : activity.data?.mau}
              to="/college-dashboard"
            />
          </ul>
        </section>
      )}
      <section aria-labelledby="waiting" className="space-y-3">
        <h2 id="waiting" className="text-lg font-bold">
          Waiting for someone
        </h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {has('member.read') && (
            <StatTile
              icon={i.UserPlusIcon}
              label="Invitations not accepted yet"
              value={pending}
              to="/members?status=pending"
            />
          )}
          {has('gradebook.approve') && (
            <StatTile
              icon={i.CheckSquareIcon}
              label="Gradebooks to approve"
              value={waiting}
              attention={busy(waiting)}
              to="/gradebooks"
            />
          )}
          {has('privacy.erasure.approve') && (
            <StatTile
              icon={i.UserMinusIcon}
              label="Erasure requests to decide"
              value={toDecide}
              attention={busy(toDecide)}
              to="/privacy/erasure"
            />
          )}
        </ul>
      </section>
    </>
  );
}
