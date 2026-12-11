import { useQuery } from '@tanstack/react-query';
import { analyticsKeys, formatCollegeTime, getReport } from '../analytics/analytics.api';
import { ChartFrame } from '../analytics/charts/ChartFrame';
import { describeSeries } from '../analytics/charts/chartMath';
import { AreaChart, HBarChart } from '../analytics/charts/charts';
import { AT_RISK_BELOW, NOMINAL_FROM } from './deptStatus';

const num = (v: unknown): number => Number(v ?? 0);

/** The charts of the institution dashboard: completion by department, daily activity and the grading backlog. */
export function AdminCharts() {
  const org = useQuery({
    queryKey: analyticsKeys.report('organisation', 'department', undefined),
    queryFn: ({ signal }) => getReport('organisation', { scope: 'department' }, signal),
    staleTime: 60_000,
  });
  const activity = useQuery({
    queryKey: analyticsKeys.report('activity', undefined, 30),
    queryFn: ({ signal }) => getReport('activity', { days: 30 }, signal),
    staleTime: 60_000,
  });
  const backlog = useQuery({
    queryKey: analyticsKeys.report('grading-backlog', undefined, undefined),
    queryFn: ({ signal }) => getReport('grading-backlog', {}, signal),
    staleTime: 60_000,
  });

  const depts = (org.data?.rows ?? [])
    .filter((r) => r.avg_completion !== null)
    .map((r) => ({ label: String(r.name), value: num(r.avg_completion) }));
  const pts = (activity.data?.rows ?? []).map((r) => ({
    label: String(r.day),
    value: num(r.active_users),
  }));
  const first = pts[0]?.value ?? 0;
  const last = pts[pts.length - 1]?.value ?? 0;
  const trendTone = last < first ? 'danger' : 'success';
  const waiting = (backlog.data?.rows ?? [])
    .map((r) => ({
      label: String(r.course_code),
      value: num(r.submissions) + num(r.attempts),
      tone: 'accent' as const,
    }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {depts.length > 0 && org.data && (
        <ChartFrame
          title="Completion by department"
          summary={describeSeries(depts, '%', 'department')}
          asOf={org.data.asOf ? formatCollegeTime(org.data.asOf, org.data.timeZone) : null}
          columns={[
            { key: 'name', label: 'Department' },
            { key: 'avg_completion', label: 'Average completion (%)' },
          ]}
          rows={org.data.rows}
        >
          <HBarChart
            max={100}
            unit="%"
            label="Average completion of required items by department"
            data={depts.map((d) => ({
              ...d,
              tone:
                d.value >= NOMINAL_FROM
                  ? ('success' as const)
                  : d.value < AT_RISK_BELOW
                    ? ('danger' as const)
                    : ('accent' as const),
            }))}
          />
        </ChartFrame>
      )}
      {pts.length > 1 && activity.data && (
        <ChartFrame
          title="Active users, last 30 days"
          summary={describeSeries(pts, 'users', 'day')}
          asOf={
            activity.data.asOf
              ? formatCollegeTime(activity.data.asOf, activity.data.timeZone)
              : null
          }
          columns={activity.data.columns.map((c) => ({ key: c.key, label: c.label }))}
          rows={activity.data.rows}
        >
          <AreaChart data={pts} tone={trendTone} label="Active users on each of the last 30 days" />
        </ChartFrame>
      )}
      {waiting.length > 0 && backlog.data && (
        <ChartFrame
          title="Work waiting to be graded"
          summary={describeSeries(waiting, '', 'course')}
          asOf={
            backlog.data.asOf ? formatCollegeTime(backlog.data.asOf, backlog.data.timeZone) : null
          }
          columns={backlog.data.columns.map((c) => ({ key: c.key, label: c.label }))}
          rows={backlog.data.rows}
        >
          <HBarChart data={waiting} label="Hand-ins and quiz attempts waiting, by course" />
        </ChartFrame>
      )}
    </div>
  );
}
