import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { BooksIcon, BuildingsIcon, ChartBarIcon, UsersThreeIcon } from '../../shared/ui/icons';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { StatusPill } from '../../shared/ui/status';
import { analyticsKeys, getUsage } from '../analytics/analytics.api';
import { ChartFrame } from '../analytics/charts/ChartFrame';
import { describeSeries } from '../analytics/charts/chartMath';
import { GroupedBarChart, HBarChart } from '../analytics/charts/charts';
import { monthChoices } from '../analytics/PlatformUsagePage';
import { ScrollRegion } from '../analytics/ScrollRegion';
import { StatTile } from '../dashboard/StatTile';

const nf = new Intl.NumberFormat('en-IN');

/**
 * The platform administrator's home. Every number is the usage report of the current month (aggregates per college, the same
 * rows as "Usage"): nothing here is entered by hand and nothing is estimated beyond what that report already says.
 */
export function PlatformHome() {
  const month = monthChoices()[0] as string;
  const q = useQuery({
    queryKey: analyticsKeys.usage(month),
    queryFn: ({ signal }) => getUsage(month, signal),
    staleTime: 60_000,
  });
  const rows = q.data?.rows ?? [];
  const active = rows.filter((r) => r.status === 'active');
  const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + pick(r), 0);
  const ready = q.data !== undefined;
  const suspended = rows.length - active.length;

  const byMembers = [...rows]
    .sort((a, b) => b.members - a.members)
    .map((r) => ({ label: r.name, value: r.members }));
  const names = rows.map((r) => r.name);
  // the chart tables show plain cells only
  const cells = rows.map((r) => ({
    name: r.name,
    members: r.members,
    activeUsers: r.activeUsers,
    billableLearners: r.billableLearners,
  }));

  return (
    <div className="space-y-6">
      <section className="hero-band on-navy p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-widest text-accent">
          Platform operations
        </p>
        <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Colleges on the platform</h1>
        <p className="mt-2 max-w-2xl text-sm text-white/80">
          Usage of {month.slice(0, 7)} for every college: people, activity, video and storage. Open
          a college to manage it.
        </p>
      </section>

      <section
        aria-label="Platform figures"
        className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6"
      >
        <StatTile
          icon={BuildingsIcon}
          label="Colleges"
          value={ready ? rows.length : undefined}
          hint={
            ready
              ? `${active.length} active${suspended > 0 ? `, ${suspended} suspended` : ''}`
              : undefined
          }
          tone={suspended > 0 ? 'warning' : 'success'}
          to="/colleges"
        />
        <StatTile
          icon={UsersThreeIcon}
          label="Members"
          value={ready ? nf.format(sum((r) => r.members)) : undefined}
        />
        <StatTile
          icon={UsersThreeIcon}
          label="Active this month"
          value={ready ? nf.format(sum((r) => r.activeUsers)) : undefined}
          hint={
            ready ? `${nf.format(sum((r) => r.billableLearners))} billable learners` : undefined
          }
          tone="success"
        />
        <StatTile
          icon={BooksIcon}
          label="Classes"
          value={ready ? nf.format(sum((r) => r.offerings)) : undefined}
          hint={ready ? `${nf.format(sum((r) => r.activeOfferings))} active` : undefined}
        />
        <StatTile
          icon={ChartBarIcon}
          label="Video watched"
          value={ready ? `${nf.format(Math.round(sum((r) => r.videoHours)))} h` : undefined}
        />
        <StatTile
          icon={ChartBarIcon}
          label="Storage"
          value={ready ? `${sum((r) => r.storageGb).toFixed(1)} GB` : undefined}
        />
      </section>

      {q.isError ? (
        <ErrorState
          title="Could not load the platform figures"
          error={q.error}
          onRetry={() => void q.refetch()}
        />
      ) : q.isPending ? (
        <ListSkeleton rows={4} label="Loading the platform figures" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={BuildingsIcon}
          title="No colleges yet"
          description="Create the first college from Colleges."
        />
      ) : (
        <>
          <section className="card p-4 sm:p-5" aria-labelledby="college-table">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="college-table" className="text-lg font-bold">
                Colleges
              </h2>
              <Link
                to={'/colleges' as '/'}
                className="text-sm font-semibold text-primary underline"
              >
                Manage colleges
              </Link>
            </div>
            <ScrollRegion label="Colleges and their usage">
              <table className="w-full min-w-[40rem] text-sm">
                <caption className="sr-only">Colleges and their usage this month</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      College
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">
                      Members
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">
                      Active
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">
                      Classes
                    </th>
                    <th scope="col" className="py-2 text-right font-semibold">
                      Storage
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.tenantId} className="border-b border-border last:border-0">
                      <th scope="row" className="py-2.5 pr-3 text-left font-medium">
                        <Link
                          to={`/colleges/${r.tenantId}` as '/'}
                          className="text-primary underline"
                        >
                          {r.name}
                        </Link>
                        <span className="block text-xs font-normal text-muted-foreground">
                          {r.slug}
                        </span>
                      </th>
                      <td className="py-2.5 pr-3">
                        <StatusPill status={r.status}>
                          {r.status === 'active' ? 'Active' : 'Suspended'}
                        </StatusPill>
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {nf.format(r.members)}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {nf.format(r.activeUsers)}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {nf.format(r.offerings)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums">
                        {r.storageGb.toFixed(1)} GB
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartFrame
              title="Members by college"
              summary={describeSeries(byMembers, '', 'college')}
              asOf={null}
              columns={[
                { key: 'name', label: 'College' },
                { key: 'members', label: 'Members' },
              ]}
              rows={cells}
            >
              <HBarChart data={byMembers} label="Members by college" />
            </ChartFrame>
            <ChartFrame
              title="Active people and billable learners"
              summary={`Active people and billable learners in ${rows.length} college${rows.length === 1 ? '' : 's'} this month.`}
              asOf={null}
              columns={[
                { key: 'name', label: 'College' },
                { key: 'activeUsers', label: 'Active people' },
                { key: 'billableLearners', label: 'Billable learners' },
              ]}
              rows={cells}
            >
              <GroupedBarChart
                categories={names}
                label="Active people and billable learners by college"
                series={[
                  {
                    name: 'Active people',
                    tone: 'success',
                    values: rows.map((r) => r.activeUsers),
                  },
                  {
                    name: 'Billable learners',
                    tone: 'primary',
                    values: rows.map((r) => r.billableLearners),
                  },
                ]}
              />
            </ChartFrame>
          </div>
          {q.data?.note && <p className="text-xs text-muted-foreground">{q.data.note}</p>}
        </>
      )}
    </div>
  );
}
