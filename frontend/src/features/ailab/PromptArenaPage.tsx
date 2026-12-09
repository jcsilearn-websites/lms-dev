import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Alert } from '../../shared/ui/alert';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';
import { listChallenges, promptKeys } from './prompt.api';

export const KIND_LABEL = { transform: 'Transform', defend: 'Defend' } as const;

/** The Prompt Arena: every published challenge with the learner's best score. */
export function PromptArenaPage() {
  const status = useQuery({
    queryKey: ailabKeys.status,
    queryFn: ({ signal }) => getStatus(signal),
  });
  const list = useQuery({
    queryKey: promptKeys.list,
    queryFn: ({ signal }) => listChallenges(signal),
    enabled: status.data?.enabled === true,
  });
  if (status.isPending) return <ListSkeleton rows={4} label="Loading the Prompt Arena" />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Prompt Arena"
        description="Write a prompt, and we run it on test cases and score it. Shorter prompts that pass the same cases score higher."
      />
      {!status.data.enabled ? (
        <Alert tone="info">
          AI Skills Lab is not switched on for your college yet. Ask an administrator.
        </Alert>
      ) : list.isPending ? (
        <ListSkeleton rows={4} label="Loading the challenges" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          title="No challenges yet"
          description="Your college has not published a prompt challenge yet."
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {list.data.items.map((c) => (
            <li key={c.id}>
              <Card className="h-full">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-semibold">{c.title}</h2>
                  <Badge tone={c.kind === 'defend' ? 'warning' : 'neutral'}>
                    {KIND_LABEL[c.kind]}
                  </Badge>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{c.brief}</p>
                <p className="mt-3 text-sm">
                  {c.bestScore === null ? (
                    'Not tried yet'
                  ) : (
                    <>
                      Your best score: <strong className="tabular-nums">{c.bestScore}</strong> of
                      100
                    </>
                  )}
                  <span className="text-muted-foreground"> · {c.caseCount} test cases</span>
                </p>
                <Link
                  to={`/ailab/prompt/${c.id}` as '/'}
                  className="mt-3 inline-flex min-h-11 items-center font-semibold text-primary underline"
                  aria-label={`${c.bestScore === null ? 'Start' : 'Try again'}: ${c.title}`}
                >
                  {c.bestScore === null ? 'Start' : 'Try again'}
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
