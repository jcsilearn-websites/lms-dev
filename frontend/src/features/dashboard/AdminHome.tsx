import type { ReportTable } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { Icon } from '../../shared/ui/icon';
import * as i from '../../shared/ui/icons';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { StatusPill } from '../../shared/ui/status';
import { analyticsKeys, getActiveUsers, getReport } from '../analytics/analytics.api';
import { ScrollRegion } from '../analytics/ScrollRegion';
import { usePermissions } from '../auth/useMe';
import { AdminSummary } from './AdminSummary';
import { AT_RISK_BELOW, departmentStatus, NOMINAL_FROM } from './deptStatus';
import { StatTile } from './StatTile';

// The charts are their own chunk: the home page of a learner never loads them.
const AdminCharts = lazy(() => import('./AdminCharts').then((m) => ({ default: m.AdminCharts })));

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function DepartmentTable({ t }: { t: ReportTable }) {
  if (t.rows.length === 0)
    return (
      <EmptyState
        icon={i.TreeStructureIcon}
        title="No departments with learners yet"
        description="Results by department appear once learners have a profile and have started working."
      />
    );
  return (
    <ScrollRegion label="Department performance">
      <table className="w-full min-w-[34rem] text-left text-sm">
        <caption className="sr-only">Department performance</caption>
        <thead>
          <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-2.5 font-semibold">
              Department
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">
              Learners
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">
              Completion
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">
              Average score
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">
              Flagged
            </th>
            <th scope="col" className="px-3 py-2.5 font-semibold">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r) => {
            const completion = num(r.avg_completion);
            const status = departmentStatus(completion);
            const flagged = num(r.flagged_learners) ?? 0;
            return (
              <tr
                key={String(r.name)}
                className="border-b border-border last:border-0 hover:bg-muted/50"
              >
                <th scope="row" className="px-3 py-3 font-semibold">
                  {String(r.name)}
                </th>
                <td className="px-3 py-3 text-right tabular-nums">{num(r.learners) ?? 0}</td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {completion === null ? '—' : `${completion}%`}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {num(r.avg_score) === null ? '—' : `${num(r.avg_score)}%`}
                </td>
                <td
                  className={`px-3 py-3 text-right tabular-nums ${flagged > 0 ? 'font-semibold text-danger' : ''}`}
                >
                  {flagged}
                </td>
                <td className="px-3 py-3">
                  <StatusPill meaning={status.meaning}>{status.word}</StatusPill>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/**
 * The institution dashboard (the home page of an administrator): the college's figures from the same reports as
 * the college dashboard, departments with a status, and the trend. Every number comes from the API.
 */
export function AdminHome() {
  const { has } = usePermissions();
  const canReport = has('report.view');
  const org = useQuery({
    queryKey: analyticsKeys.report('organisation', 'department', undefined),
    queryFn: ({ signal }) => getReport('organisation', { scope: 'department' }, signal),
    enabled: canReport,
    staleTime: 60_000,
  });
  const active = useQuery({
    queryKey: analyticsKeys.activeUsers,
    queryFn: ({ signal }) => getActiveUsers(signal),
    enabled: canReport,
    staleTime: 60_000,
  });
  const rows = org.data?.rows ?? [];
  const sum = (key: string) => rows.reduce((n, r) => n + (num(r[key]) ?? 0), 0);
  const rated = rows.filter((r) => num(r.avg_completion) !== null);
  const weighted = rated.reduce((n, r) => n + (num(r.learners) ?? 0), 0);
  const completion =
    weighted > 0
      ? Math.round(
          (rated.reduce((n, r) => n + (num(r.avg_completion) ?? 0) * (num(r.learners) ?? 0), 0) /
            weighted) *
            10,
        ) / 10
      : null;
  const flagged = org.isError ? null : org.data ? sum('flagged_learners') : undefined;
  const state = (v: number | null | undefined, text: (n: number) => string) =>
    v === undefined || v === null ? undefined : text(v);

  return (
    <div className="space-y-8">
      {canReport && (
        <section aria-labelledby="kpis" className="space-y-3">
          <h2 id="kpis" className="sr-only">
            The college in numbers
          </h2>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatTile
              icon={i.UsersThreeIcon}
              label="Learners"
              value={org.isError ? null : org.data ? sum('learners') : undefined}
              hint="with a department"
              to="/members"
            />
            <StatTile
              icon={i.TrendUpIcon}
              label="Active today"
              value={active.isError ? null : active.data?.dau}
              hint={state(active.data?.mau, (n) => `${n} people active in 30 days`)}
              tone={active.data && active.data.dau > 0 ? 'success' : 'neutral'}
            />
            <StatTile
              icon={i.TreeStructureIcon}
              label="Departments"
              value={org.isError ? null : org.data ? rows.length : undefined}
              to="/academics"
            />
            <StatTile
              icon={i.CheckCircleIcon}
              label="Average completion"
              value={
                org.isError
                  ? null
                  : org.data
                    ? completion === null
                      ? '—'
                      : `${completion}%`
                    : undefined
              }
              hint={
                completion === null
                  ? undefined
                  : completion >= NOMINAL_FROM
                    ? 'on track'
                    : completion < AT_RISK_BELOW
                      ? 'below target'
                      : 'on watch'
              }
              tone={
                completion === null
                  ? 'neutral'
                  : completion >= NOMINAL_FROM
                    ? 'success'
                    : completion < AT_RISK_BELOW
                      ? 'danger'
                      : 'warning'
              }
            />
            <StatTile
              icon={i.FlagIcon}
              label="Learners flagged"
              value={flagged}
              hint="by your at-risk rules"
              tone={flagged ? 'danger' : 'neutral'}
            />
          </ul>
        </section>
      )}
      <AdminSummary showActivity={false} />
      {canReport && (
        <section aria-labelledby="departments" className="card p-4 sm:p-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="departments" className="text-lg font-bold">
              Department performance
            </h2>
            <Link
              to={'/college-dashboard' as '/'}
              className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-primary underline"
            >
              Full college dashboard
              <Icon icon={i.ArrowRightIcon} size="sm" />
            </Link>
          </div>
          {org.isLoading ? (
            <ListSkeleton rows={4} label="Loading departments" />
          ) : org.isError ? (
            <ErrorState
              title="Could not load the department figures"
              error={org.error}
              onRetry={() => void org.refetch()}
            />
          ) : org.data ? (
            <>
              <DepartmentTable t={org.data} />
              <p className="mt-3 text-xs text-muted-foreground">
                Status by average completion: Nominal from {NOMINAL_FROM}%, At risk below{' '}
                {AT_RISK_BELOW}%, Watch in between.
              </p>
            </>
          ) : null}
        </section>
      )}
      {canReport && (
        <Suspense fallback={<ListSkeleton rows={3} label="Loading charts" />}>
          <AdminCharts />
        </Suspense>
      )}
    </div>
  );
}
