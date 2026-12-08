import type { CohortAnalytics } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { batchAnalytics, teachingOptions, trainerKeys } from './trainer.api';
import { when } from './words';

/** The numbers of one of the caller's own batches. Rollups only: every figure carries the time it was worked out. */
export function BatchesPage() {
  const options = useQuery({
    queryKey: trainerKeys.options,
    queryFn: ({ signal }) => teachingOptions(signal),
  });
  const [picked, setPicked] = useState('');
  const batchId = picked || options.data?.batches[0]?.batchId || '';
  return (
    <div className="space-y-4">
      <PageHeader
        title="Batch analytics"
        description="Completion, time taken, where learners stop and which skills need work, for the batches you train."
      />
      {options.isPending ? (
        <ListSkeleton rows={4} label="Loading your batches" />
      ) : options.isError ? (
        <ErrorState error={options.error} onRetry={() => void options.refetch()} />
      ) : options.data.batches.length === 0 ? (
        <EmptyState
          title="You do not train a batch"
          description="An administrator adds trainers to a training batch."
        />
      ) : (
        <>
          <Select label="Batch" value={batchId} onChange={(e) => setPicked(e.target.value)}>
            {options.data.batches.map((b) => (
              <option key={b.batchId} value={b.batchId}>
                {b.programTitle}: {b.name}
              </option>
            ))}
          </Select>
          <Numbers key={batchId} batchId={batchId} />
        </>
      )}
    </div>
  );
}

function Numbers({ batchId }: { batchId: string }) {
  const q = useQuery({
    queryKey: trainerKeys.batch(batchId),
    queryFn: ({ signal }) => batchAnalytics(batchId, signal),
  });
  if (q.isPending) return <ListSkeleton rows={5} label="Loading the numbers" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <CohortView data={q.data} />;
}

const percent = (rate: number) => `${Math.round(rate)}%`;

export function CohortView({ data }: { data: CohortAnalytics }) {
  const { summary, learners } = data;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {learners} {learners === 1 ? 'learner' : 'learners'} ·{' '}
        {data.asOf ? `As of ${when(data.asOf)}` : 'Not worked out yet'}
      </p>
      {data.updating ? (
        <EmptyState
          title="The numbers are being updated"
          description="Someone left the batch since they were last worked out. The head count is current; the rest returns after the next refresh."
        />
      ) : data.suppressed ? (
        <EmptyState
          title="Too few learners to show numbers"
          description="Figures are shown from five learners up, so that nobody can be picked out of them."
        />
      ) : !summary ? (
        <EmptyState
          title="No numbers yet"
          description="They are worked out in the background a short while after learners start."
        />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Completion rate', percent(summary.completionRate)],
              [
                'Days to complete (average)',
                summary.averageDaysToComplete === null
                  ? 'Nobody yet'
                  : String(Math.round(summary.averageDaysToComplete * 10) / 10),
              ],
              ['Active this week', String(summary.activeThisWeek)],
              ['Certificates', String(summary.certificates)],
            ].map(([name, value]) => (
              <div key={name} className="card p-4">
                <dt className="text-sm text-muted-foreground">{name}</dt>
                <dd className="text-2xl font-bold">{value}</dd>
              </div>
            ))}
          </dl>
          <Card title="Where learners stop">
            <Table
              caption="Share of learners who finished each step, in program order"
              head={['Step', 'Finished', 'Share']}
              rows={data.items.map((i) => ({
                key: i.itemId,
                cells: [i.title, String(i.completed), percent(i.completionRate)],
                bar: i.completionRate,
              }))}
            />
          </Card>
          <Card title="Skill gaps">
            {data.skills.length === 0 ? (
              <p className="text-sm text-muted-foreground">This program measures no skill.</p>
            ) : (
              <Table
                caption="Average score of each skill, weakest first"
                head={['Skill', 'Below target', 'Average']}
                rows={[...data.skills]
                  .sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101))
                  .map((s) => ({
                    key: s.skillId,
                    cells: [
                      s.name,
                      `${s.belowTarget} of ${s.learnersWithEvidence}`,
                      s.percent === null ? 'No evidence yet' : percent(s.percent),
                    ],
                    bar: s.percent ?? 0,
                  }))}
              />
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function Table({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: { key: string; cells: string[]; bar: number }[];
}) {
  return (
    <table className="w-full table-fixed text-left text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-border">
          <th scope="col" className="w-1/2 py-2 pr-2">
            {head[0]}
          </th>
          <th scope="col" className="py-2 pr-2">
            {head[1]}
          </th>
          <th scope="col" className="py-2">
            {head[2]}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-b border-border">
            <th scope="row" className="break-words py-2 pr-2 font-medium">
              {r.cells[0]}
            </th>
            <td className="py-2 pr-2 tabular-nums">{r.cells[1]}</td>
            <td className="py-2 tabular-nums">
              {r.cells[2]}
              <Bar value={r.bar} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Decoration beside the number that says the same. */
function Bar({ value }: { value: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      className="mt-1 block h-1.5 w-full"
    >
      <rect width="100" height="4" className="fill-muted" />
      <rect width={Math.max(0, Math.min(100, value))} height="4" className="fill-primary" />
    </svg>
  );
}
