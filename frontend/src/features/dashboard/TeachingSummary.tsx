import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import * as i from '../../shared/ui/icons';
import { ErrorState, Skeleton } from '../../shared/ui/states';
import { analyticsKeys, formatCollegeTime, getTeachingDashboard } from '../analytics/analytics.api';
import { StatTile } from './StatTile';

const TeachingCharts = lazy(() =>
  import('./TeachingCharts').then((m) => ({ default: m.TeachingCharts })),
);

const more = 'inline-flex min-h-11 items-center font-semibold text-primary underline sm:min-h-9';

/** The instructor's home: what waits to be graded, who may need help, and the next deadlines, course by course. */
export function TeachingSummary() {
  const q = useQuery({
    queryKey: analyticsKeys.teaching,
    queryFn: ({ signal }) => getTeachingDashboard(signal),
    staleTime: 60_000,
  });
  const offerings = q.data?.offerings ?? [];
  const zone = q.data?.timeZone ?? 'UTC';
  const total = (pick: (o: (typeof offerings)[number]) => number) =>
    q.data ? offerings.reduce((n, o) => n + pick(o), 0) : q.isError ? null : undefined;
  const handIns = total((o) => o.backlogSubmissions);
  const quizzes = total((o) => o.backlogAttempts);
  const flagged = total((o) => o.atRiskCount);
  // learner-weighted mean of the classes that have a figure
  const withFigure = offerings.filter((o) => o.averageProgressPercent !== null && o.learners > 0);
  const weight = withFigure.reduce((n, o) => n + o.learners, 0);
  const avg =
    weight === 0
      ? null
      : Math.round(
          withFigure.reduce((n, o) => n + (o.averageProgressPercent ?? 0) * o.learners, 0) / weight,
        );
  return (
    <section aria-labelledby="teaching" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="teaching" className="text-lg font-bold">
          Your classes
        </h2>
        <Link to={'/teaching' as '/'} className={`${more} text-sm`}>
          All teaching figures
        </Link>
      </div>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile
          icon={i.BooksIcon}
          label="My classes"
          value={q.data ? offerings.length : q.isError ? null : undefined}
          hint="you teach or assist"
        />
        <StatTile
          icon={i.UsersThreeIcon}
          label="Learners"
          value={total((o) => o.learners)}
          hint="across your classes"
        />
        <StatTile
          icon={i.ClipboardTextIcon}
          label="Waiting to grade"
          value={
            handIns === undefined || quizzes === undefined
              ? undefined
              : (handIns ?? 0) + (quizzes ?? 0)
          }
          hint={q.data ? `${handIns} hand-ins, ${quizzes} quiz answers` : undefined}
          tone={handIns || quizzes ? 'warning' : 'success'}
        />
        <StatTile
          icon={i.FlagIcon}
          label="Learners flagged"
          value={flagged}
          hint="by your college's at-risk rules"
          tone={flagged ? 'danger' : 'neutral'}
        />
        <StatTile
          icon={i.ChartBarIcon}
          label="Average progress"
          value={avg === null ? (q.data ? 'None yet' : undefined) : `${avg}%`}
          hint={avg === null ? undefined : 'of required work, weighted by learners'}
          tone={avg === null ? 'neutral' : avg >= 60 ? 'success' : avg >= 40 ? 'warning' : 'danger'}
        />
      </ul>
      {offerings.length > 0 && (
        <Suspense fallback={null}>
          <TeachingCharts offerings={offerings} />
        </Suspense>
      )}
      {q.isLoading ? (
        <div role="status" aria-label="Loading your teaching summary">
          <Skeleton className="h-24 w-full" />
        </div>
      ) : q.isError ? (
        <ErrorState
          title="Could not load your teaching summary"
          error={q.error}
          onRetry={() => void q.refetch()}
        />
      ) : (
        offerings.length > 0 && (
          <ul className="card divide-y divide-border">
            {offerings.map((o) => (
              <li key={o.offeringId} className="flex flex-wrap items-center gap-x-6 gap-y-1 p-4">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold">{o.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {o.backlogSubmissions + o.backlogAttempts === 0
                      ? 'Nothing waiting to be graded'
                      : `${o.backlogSubmissions} hand-ins and ${o.backlogAttempts} quiz answers waiting`}
                    {' · '}
                    {o.nextDeadline
                      ? `next deadline ${formatCollegeTime(o.nextDeadline, zone)}`
                      : 'no deadline ahead'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-4 text-sm">
                  <Link to={`/offerings/${o.offeringId}/dashboard` as '/'} className={more}>
                    Course dashboard
                  </Link>
                  <Link to={`/offerings/${o.offeringId}/at-risk` as '/'} className={more}>
                    Flagged learners ({o.atRiskCount})
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}
