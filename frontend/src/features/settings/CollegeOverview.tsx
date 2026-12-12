import type { AcademicYearDto, AilabSettings, AnalyticsSettings } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { api } from '../../shared/api/client';
import { Card } from '../../shared/ui/layout';
import { Skeleton } from '../../shared/ui/states';
import { StatusPill } from '../../shared/ui/status';
import { usePermissions } from '../auth/useMe';

// What the college's own record holds, beside the branding: the current academic year, the time zone every day is counted in, the AI Skills Lab
// switch, and how many departments and courses there are. Each line reads its own endpoint and simply drops out if that read is not
// available (it never shows an error card in a settings page). Editing happens where each thing lives: the links go there.

interface Page<T> {
  items: T[];
  nextCursor?: string | null;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-semibold">{children}</dd>
    </div>
  );
}

const countOf = (p: Page<unknown> | undefined) =>
  p ? `${p.items.length}${p.nextCursor ? '+' : ''}` : undefined;

export function CollegeOverview() {
  const { has } = usePermissions();
  const year = useQuery({
    queryKey: ['college-overview', 'year'],
    queryFn: ({ signal }) =>
      api<Page<AcademicYearDto>>('/academic-years', {
        signal,
        query: { current: true, limit: 1 },
      }),
    enabled: has('academic.read') || has('academic.manage'),
    retry: false,
  });
  const zone = useQuery({
    queryKey: ['college-overview', 'zone'],
    queryFn: ({ signal }) => api<AnalyticsSettings>('/analytics/settings', { signal }),
    retry: false,
  });
  const lab = useQuery({
    queryKey: ['college-overview', 'ailab'],
    queryFn: ({ signal }) => api<AilabSettings>('/ailab/settings', { signal }),
    enabled: has('ailab.manage'),
    retry: false,
  });
  const departments = useQuery({
    queryKey: ['college-overview', 'departments'],
    queryFn: ({ signal }) => api<Page<unknown>>('/departments', { signal, query: { limit: 100 } }),
    retry: false,
  });
  const courses = useQuery({
    queryKey: ['college-overview', 'courses'],
    queryFn: ({ signal }) => api<Page<unknown>>('/courses', { signal, query: { limit: 100 } }),
    enabled: has('course.read'),
    retry: false,
  });
  const current = year.data?.items[0];
  const loading = [year, zone, lab, departments, courses].some(
    (q) => q.isPending && q.fetchStatus !== 'idle',
  );
  return (
    <Card title="Your college at a glance">
      {loading && !zone.data ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <dl className="divide-y divide-border">
          {year.data && (
            <Row label="Current academic year">
              {current ? (
                <>
                  {current.label}{' '}
                  <span className="font-normal text-muted-foreground">
                    ({current.startDate} to {current.endDate})
                  </span>
                </>
              ) : (
                'None set yet'
              )}
            </Row>
          )}
          {zone.data && <Row label="Time zone">{zone.data.timeZone}</Row>}
          {lab.data && (
            <Row label="AI Skills Lab">
              <span className="inline-flex items-center gap-2">
                <StatusPill meaning={lab.data.enabled ? 'positive' : 'neutral'}>
                  {lab.data.enabled ? 'On' : 'Off'}
                </StatusPill>
                <span className="font-normal text-muted-foreground">
                  {lab.data.dailyCallsPerMember} calls a day each, {lab.data.dailyCallsPerTenant}{' '}
                  for the college
                </span>
              </span>
            </Row>
          )}
          {departments.data && <Row label="Departments">{countOf(departments.data)}</Row>}
          {courses.data && <Row label="Courses in the catalogue">{countOf(courses.data)}</Row>}
        </dl>
      )}
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {has('academic.manage') && (
          <Link to={'/academics' as '/'} className="font-semibold text-primary underline">
            Academic setup
          </Link>
        )}
        {has('tenant.manage') ? (
          <Link to={'/analytics-settings' as '/'} className="font-semibold text-primary underline">
            Analytics settings
          </Link>
        ) : null}
        {has('ailab.manage') && (
          <Link to={'/ailab/manage' as '/'} className="font-semibold text-primary underline">
            Manage the AI lab
          </Link>
        )}
      </p>
    </Card>
  );
}
