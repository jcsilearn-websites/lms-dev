import type { Progress } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Alert } from '../../shared/ui/alert';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';
import { ProgressRing } from './ProgressRing';
import { getProgress, LEVEL_WORDS, progressKeys } from './progress.api';

const DOMAINS = [
  {
    key: 'llm',
    name: 'LLM Lab',
    text: 'Tune a document assistant and see how settings change what it finds. Explore how a model answers the same prompt differently.',
    to: '/ailab/llm',
  },
  {
    key: 'genai',
    name: 'Prompt Arena',
    text: 'Write prompts for set tasks, see them scored on test cases, and learn to defend a model against prompt injection.',
    to: '/ailab/prompt',
  },
  {
    key: 'data',
    name: 'Power BI & Data Analytics',
    text: 'Analyse data made just for you, answer business questions, and get your Power BI project checked.',
    to: '/ailab/data',
  },
  {
    key: 'security',
    name: 'Cyber Security & Ethical Hacking',
    text: 'Read logs like a SOC analyst, review code for flaws and solve offline puzzles. Nothing is ever run.',
    to: '/ailab/security',
  },
] as const;

/** The four domains. All four exist. */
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
  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Skills Lab"
        description="Hands-on practice with the ideas behind today's AI tools."
        actions={
          canManage ? (
            <Link
              to={'/ailab/manage' as '/'}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline"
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
      <ul className="grid gap-4 sm:grid-cols-2">
        {DOMAINS.map((d) => (
          <li key={d.name}>
            <Card className="h-full">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg font-semibold">{d.name}</h2>
                {!d.to && <Badge>Coming soon</Badge>}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{d.text}</p>
              {enabled && progress.data && (
                <DomainProgress
                  p={progress.data.domains.find((x) => x.domain === d.key)}
                  name={d.name}
                />
              )}
              {d.to && enabled && (
                <Link
                  to={d.to as '/'}
                  className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary underline"
                >
                  Open {d.name}
                </Link>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** the learner's LAB level in one domain: a ring, the level in words and the next step (not a certificate) */
function DomainProgress({ p, name }: { p: Progress['domains'][number] | undefined; name: string }) {
  if (!p) return null;
  const words = LEVEL_WORDS[p.level];
  return (
    <div className="mt-3 flex items-center gap-3 rounded-md bg-muted p-3">
      <ProgressRing
        score={p.score}
        label={
          p.score === null
            ? `${name}: nothing to score yet`
            : `${name}: score ${p.score} out of 100`
        }
      />
      <div className="min-w-0 text-sm">
        <p className="font-semibold">
          Lab level: {words}
          {p.published > 0 && (
            <span className="ml-2 font-normal text-muted-foreground">
              {p.attempted} of {p.published} tried
            </span>
          )}
        </p>
        <p className="text-muted-foreground">{p.nextStep}</p>
      </div>
    </div>
  );
}
