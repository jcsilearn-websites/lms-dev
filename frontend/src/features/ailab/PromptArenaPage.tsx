import { useQuery } from '@tanstack/react-query';
import { Alert } from '../../shared/ui/alert';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';
import { ItemList, ItemRow, LabHeader } from './components/lab';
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
      <LabHeader
        domain="genai"
        back={{ to: '/ailab', label: 'AI Skills Lab' }}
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
        <ItemList>
          {list.data.items.map((c) => {
            const label = c.bestScore === null ? 'Start' : 'Try again';
            return (
              <ItemRow
                key={c.id}
                title={c.title}
                tag={KIND_LABEL[c.kind]}
                text={c.brief}
                meta={[
                  ['Test cases', c.caseCount],
                  ['Best score', c.bestScore === null ? 'Not tried yet' : `${c.bestScore} of 100`],
                ]}
                action={{ to: `/ailab/prompt/${c.id}`, label, name: `${label}: ${c.title}` }}
              />
            );
          })}
        </ItemList>
      )}
    </div>
  );
}
