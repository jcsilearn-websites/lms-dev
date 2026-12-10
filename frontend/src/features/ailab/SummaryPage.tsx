import type { Summary, SummaryDomain } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Alert } from '../../shared/ui/alert';
import { Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ChartFrame } from '../analytics/charts/ChartFrame';
import { BarChart } from '../analytics/charts/charts';
import { usePermissions } from '../auth/useMe';
import { getSummary, progressKeys } from './progress.api';

const NAMES = {
  llm: 'LLM Lab',
  genai: 'Prompt Arena',
  data: 'Power BI & Data Analytics',
  security: 'Cyber Security & Ethical Hacking',
} as const;
const BUCKETS = [
  '0-9',
  '10-19',
  '20-29',
  '30-39',
  '40-49',
  '50-59',
  '60-69',
  '70-79',
  '80-89',
  '90-100',
];

function DomainCard({ d, min }: { d: SummaryDomain; min: number }) {
  const name = NAMES[d.domain];
  if (d.published === 0)
    return (
      <Card title={name}>
        <p className="text-sm text-muted-foreground">Nothing is published here yet.</p>
      </Card>
    );
  if (d.suppressed || !d.histogram)
    return (
      <Card title={name}>
        <p className="text-sm">
          {d.attempted} {d.attempted === 1 ? 'member has' : 'members have'} tried this so far.
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Levels and scores are shown once {min} or more members have tried, so that no one can be
          picked out.
        </p>
      </Card>
    );
  const hist = d.histogram;
  return (
    <Card title={name}>
      <ul className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <li>
          <strong>{d.attempted}</strong> tried
        </li>
        <li>
          <strong>{d.practitioner ?? 0}</strong> Practitioner or above
        </li>
        <li>
          <strong>{d.proven ?? 0}</strong> Proven
        </li>
        <li>
          Average score <strong>{d.averageBest ?? 0}</strong>
        </li>
      </ul>
      <ChartFrame
        title={`${name}: members by score`}
        summary={`${d.attempted} members tried; ${d.practitioner ?? 0} reached Practitioner or above and ${d.proven ?? 0} are Proven. The average score is ${d.averageBest ?? 0} out of 100.`}
        columns={[
          { key: 'range', label: 'Score' },
          { key: 'members', label: 'Members' },
        ]}
        rows={hist.map((n, i) => ({ range: BUCKETS[i] ?? '', members: n }))}
      >
        <BarChart
          data={hist.map((n, i) => ({ label: BUCKETS[i] ?? '', value: n }))}
          label={`${name}: number of members in each score band`}
        />
      </ChartFrame>
    </Card>
  );
}

/** Staff: the HOD view. Counts and score bands per domain, never a name; the figures are for the college as a whole. */
export function SummaryPage() {
  const perms = usePermissions();
  const q = useQuery({
    queryKey: progressKeys.summary,
    queryFn: ({ signal }) => getSummary(signal),
    enabled: perms.has('ailab.manage'),
  });
  if (!perms.has('ailab.manage')) return <EmptyState title="This page is for administrators" />;
  if (q.isPending) return <ListSkeleton rows={4} label="Loading the summary" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const s: Summary = q.data;
  const none = s.domains.every((d) => d.attempted === 0);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Lab summary"
        description={`How the whole college is doing in AI Skills Lab (${s.members} members). A lab level is practice progress, not a certificate.`}
      />
      <p className="text-sm text-muted-foreground">
        As of {new Date(s.asOf).toLocaleString()}. Scores are the best of each member's attempts.
        This is the whole college; it cannot yet be narrowed to one batch.
      </p>
      {none && (
        <Alert tone="info">
          Nobody has tried a challenge yet. The figures appear here as members start.
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {s.domains.map((d) => (
          <DomainCard key={d.domain} d={d} min={s.minMembers} />
        ))}
      </div>
    </div>
  );
}
