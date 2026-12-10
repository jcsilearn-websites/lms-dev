import type { Progress } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Alert } from '../../shared/ui/alert';
import { Icon } from '../../shared/ui/icon';
import { ArrowRightIcon } from '../../shared/ui/icons';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';
import { DOMAINS, type DomainKey, LabHeader } from './components/lab';
import { ProgressRing } from './ProgressRing';
import { getProgress, LEVEL_WORDS, progressKeys } from './progress.api';

const ABOUT: Record<DomainKey, string> = {
  llm: 'Tune a document assistant and see how settings change what it finds and how a model answers.',
  genai:
    'Write prompts for set tasks, scored on test cases, and defend a model against prompt injection.',
  data: 'Analyse data made just for you, answer business questions and have your Power BI project checked.',
  security:
    'Read logs like a SOC analyst, review code for flaws and solve offline puzzles. Nothing is ever run.',
};
const ORDER = ['llm', 'genai', 'data', 'security'] as const;

type Domain = Progress['domains'][number];

/**
 * What to practise next: a domain with challenges still untried (a started one first), else the lowest score that is not yet Proven.
 * Nothing records when a learner last worked, so this never claims to be "where you left off".
 */
function nextDomain(domains: Domain[], aiAvailable: boolean): Domain | undefined {
  const open = domains.filter(
    (d) => d.published > 0 && (aiAvailable || d.domain === 'data' || d.domain === 'security'),
  );
  return (
    open.find((d) => d.attempted > 0 && d.attempted < d.published) ??
    open.find((d) => d.attempted === 0) ??
    open.filter((d) => d.level !== 'proven').sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0]
  );
}

/** The four domains, with the learner's lab level in each and one thing to do next. */
export function AilabHomePage() {
  const q = useQuery({ queryKey: ailabKeys.status, queryFn: ({ signal }) => getStatus(signal) });
  const progress = useQuery({
    queryKey: progressKeys.mine,
    queryFn: ({ signal }) => getProgress(signal),
    enabled: q.data?.enabled === true,
  });
  if (q.isPending) return <ListSkeleton rows={4} label="Loading AI Skills Lab" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { enabled, canManage, aiAvailable } = q.data;
  // the progress is asked for only while the lab is on; a failed read never hides the domains themselves
  const next =
    enabled && progress.data ? nextDomain(progress.data.domains, aiAvailable) : undefined;
  return (
    <div className="space-y-5">
      <LabHeader
        title="AI Skills Lab"
        description="Hands-on practice with the ideas behind today's AI tools."
        actions={
          canManage ? (
            <Link
              to={'/ailab/manage' as '/'}
              className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm font-semibold hover:bg-muted"
            >
              Manage the lab
            </Link>
          ) : undefined
        }
      />
      {!enabled && (
        <Alert tone="info">
          AI Skills Lab is not switched on for your college yet.
          {canManage ? ' Switch it on under "Manage the lab".' : ' Ask an administrator.'}
        </Alert>
      )}
      {enabled && !aiAvailable && (
        <Alert tone="info">
          The AI helper is not available at the moment, so the LLM Lab and the Prompt Arena cannot
          run. Power BI & Data Analytics does not need it and works as usual.
        </Alert>
      )}
      {next && (
        <section
          aria-label="Practise next"
          className="card flex flex-col gap-3 border-l-4 border-l-accent p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Practise next
            </p>
            <p className="mt-1 font-semibold">{DOMAINS[next.domain].name}</p>
            <p className="text-sm text-muted-foreground tabular-nums">
              {next.attempted} of {next.published}{' '}
              {next.published === 1 ? 'challenge' : 'challenges'} tried
            </p>
          </div>
          <Link
            to={DOMAINS[next.domain].to as '/'}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground"
          >
            {next.attempted > 0 ? 'Continue' : 'Start'}
            <Icon icon={ArrowRightIcon} size="sm" />
          </Link>
        </section>
      )}
      <ul className="card divide-y divide-border">
        {ORDER.map((key) => {
          const d = DOMAINS[key];
          const p = progress.data?.domains.find((x) => x.domain === key);
          return (
            <li
              key={key}
              className="grid gap-3 p-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-6"
            >
              <div className="flex gap-3">
                <Icon icon={d.icon} size="tile" />
                <div className="min-w-0">
                  <h2 className="text-base font-semibold">{d.name}</h2>
                  <p className="text-sm text-muted-foreground">{ABOUT[key]}</p>
                </div>
              </div>
              {enabled && p ? <DomainProgress p={p} name={d.name} /> : <span />}
              {enabled && (
                <Link
                  to={d.to as '/'}
                  aria-label={`Open ${d.name}`}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-border px-4 text-sm font-semibold hover:bg-muted"
                >
                  Open
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** the learner's LAB level in one domain: a ring, the level in words and the next step (not a certificate) */
function DomainProgress({ p, name }: { p: Domain; name: string }) {
  return (
    <div className="flex items-center gap-3">
      <ProgressRing
        score={p.score}
        label={
          p.score === null
            ? `${name}: nothing to score yet`
            : `${name}: score ${p.score} out of 100`
        }
      />
      <div className="min-w-0 text-sm">
        <p className="flex flex-wrap gap-x-2">
          <span className="font-semibold">Lab level: {LEVEL_WORDS[p.level]}</span>
          {p.published > 0 && (
            <span className="text-muted-foreground tabular-nums">
              {p.attempted} of {p.published} tried
            </span>
          )}
        </p>
        <p className="text-muted-foreground">{p.nextStep}</p>
      </div>
    </div>
  );
}
