import type { TeachingDashboard } from '@lms/backend/contracts';
import { ChartFrame } from '../analytics/charts/ChartFrame';
import { describeSeries } from '../analytics/charts/chartMath';
import { GroupedBarChart, HBarChart } from '../analytics/charts/charts';

type Offering = TeachingDashboard['offerings'][number];

/** Two charts from the teaching dashboard's own rows: progress by class, and what waits to be graded by class. */
export function TeachingCharts({ offerings }: { offerings: Offering[] }) {
  const progress = offerings
    .filter((o) => o.averageProgressPercent !== null)
    .map((o) => {
      const value = Math.round(o.averageProgressPercent ?? 0);
      return {
        label: o.title,
        value,
        tone:
          value >= 60
            ? ('success' as const)
            : value >= 40
              ? ('accent' as const)
              : ('danger' as const),
      };
    });
  const waiting = offerings.filter((o) => o.backlogSubmissions + o.backlogAttempts > 0);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {progress.length > 0 && (
        <ChartFrame
          title="Average progress by class"
          summary={describeSeries(progress, '%', 'class')}
          asOf={null}
          columns={[
            { key: 'title', label: 'Class' },
            { key: 'progress', label: 'Average progress (%)' },
          ]}
          rows={progress.map((p) => ({ title: p.label, progress: p.value }))}
        >
          <HBarChart data={progress} label="Average progress by class" unit="%" max={100} />
        </ChartFrame>
      )}
      {waiting.length > 0 ? (
        <ChartFrame
          title="Waiting to be graded"
          summary={`${waiting.reduce((n, o) => n + o.backlogSubmissions + o.backlogAttempts, 0)} items wait in ${waiting.length} class${waiting.length === 1 ? '' : 'es'}.`}
          asOf={null}
          columns={[
            { key: 'title', label: 'Class' },
            { key: 'handIns', label: 'Hand-ins' },
            { key: 'quizzes', label: 'Quiz answers' },
          ]}
          rows={waiting.map((o) => ({
            title: o.title,
            handIns: o.backlogSubmissions,
            quizzes: o.backlogAttempts,
          }))}
        >
          <GroupedBarChart
            categories={waiting.map((o) => o.title)}
            label="Hand-ins and quiz answers waiting, by class"
            series={[
              {
                name: 'Hand-ins',
                tone: 'accent',
                values: waiting.map((o) => o.backlogSubmissions),
              },
              {
                name: 'Quiz answers',
                tone: 'primary',
                values: waiting.map((o) => o.backlogAttempts),
              },
            ]}
          />
        </ChartFrame>
      ) : (
        <div className="card flex items-center p-5 text-sm text-muted-foreground">
          Nothing is waiting to be graded in your classes.
        </div>
      )}
    </div>
  );
}
