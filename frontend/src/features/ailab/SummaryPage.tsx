import type { Summary, SummaryDomain } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Alert } from '../../shared/ui/alert';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ChartFrame } from '../analytics/charts/ChartFrame';
import { BarChart } from '../analytics/charts/charts';
import { usePermissions } from '../auth/useMe';
import { DOMAINS, KpiRow, LabHeader } from './components/lab';
import { ManageNav } from './components/ManageNav';
import { getSummary, progressKeys } from './progress.api';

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

/** a figure that is not shown (too few members, or nothing published) */
const NONE = '–';

function Overview({ domains }: { domains: SummaryDomain[] }) {
  const cell = 'px-3 py-2 text-right tabular-nums';
  return (
    <section
      aria-label="Figures by domain (scrolls sideways)"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard
      tabIndex={0}
      className="card overflow-x-auto"
    >
      <table className="w-full min-w-xl text-sm">
        <caption className="sr-only">Figures by domain</caption>
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">
              Domain
            </th>
            {[
              'Challenges',
              'Members tried',
              'Practitioner or above',
              'Proven',
              'Average score',
            ].map((h) => (
              <th key={h} scope="col" className="px-3 py-2 text-right font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {domains.map((d) => {
            const shown = !d.suppressed && d.published > 0;
            return (
              <tr key={d.domain}>
                <th scope="row" className="px-3 py-2 text-left font-semibold">
                  {DOMAINS[d.domain].name}
                </th>
                <td className={cell}>{d.published}</td>
                <td className={cell}>{d.attempted}</td>
                <td className={cell}>{shown ? (d.practitioner ?? 0) : NONE}</td>
                <td className={cell}>{shown ? (d.proven ?? 0) : NONE}</td>
                <td className={cell}>{shown ? (d.averageBest ?? 0) : NONE}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Distribution({ d }: { d: SummaryDomain }) {
  const name = DOMAINS[d.domain].short;
  const hist = d.histogram ?? [];
  return (
    <ChartFrame
      title={`${name}: members by score`}
      summary={`Best score of each of the ${d.attempted} members who tried, in bands of ten; the average is ${d.averageBest ?? 0} out of 100.`}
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
  );
}

/** why a domain has no chart */
function Withheld({ d, min }: { d: SummaryDomain; min: number }) {
  return (
    <li className="p-4 text-sm">
      <h2 className="font-semibold">{DOMAINS[d.domain].name}</h2>
      {d.published === 0 ? (
        <p className="text-muted-foreground">Nothing is published here yet.</p>
      ) : (
        <p className="text-muted-foreground">
          {d.attempted} {d.attempted === 1 ? 'member has' : 'members have'} tried this so far.
          Levels and scores are shown once {min} or more members have tried, so that no one can be
          picked out.
        </p>
      )}
    </li>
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
  const asOf = new Date(s.asOf).toLocaleString();
  const none = s.domains.every((d) => d.attempted === 0);
  const charted = s.domains.filter((d) => d.published > 0 && !d.suppressed && d.histogram);
  const withheld = s.domains.filter((d) => !charted.includes(d));
  return (
    <div className="space-y-5">
      <LabHeader
        title="Lab summary"
        description="How the whole college is doing in AI Skills Lab. A lab level is practice progress, not a certificate."
      />
      <ManageNav />
      {none && (
        <Alert tone="info">
          Nobody has tried a challenge yet. The figures appear here as members start.
        </Alert>
      )}
      <KpiRow
        items={[
          { label: 'Members', value: s.members },
          { label: 'Challenges published', value: s.domains.reduce((n, d) => n + d.published, 0) },
          {
            label: 'Domains with activity',
            value: `${s.domains.filter((d) => d.attempted > 0).length} of ${s.domains.length}`,
          },
        ]}
      />
      <Overview domains={s.domains} />
      {charted.length > 0 && (
        <div className="grid gap-4 xl:grid-cols-2">
          {charted.map((d) => (
            <Distribution key={d.domain} d={d} />
          ))}
        </div>
      )}
      {withheld.length > 0 && (
        <ul className="card divide-y divide-border">
          {withheld.map((d) => (
            <Withheld key={d.domain} d={d} min={s.minMembers} />
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        As of {asOf}. Scores are the best of each member's attempts. This is the whole college; it
        cannot yet be narrowed to one batch.
      </p>
    </div>
  );
}
