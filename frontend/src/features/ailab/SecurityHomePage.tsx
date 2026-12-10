import { useQuery } from '@tanstack/react-query';
import { Alert } from '../../shared/ui/alert';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';
import { ItemList, ItemRow, LabHeader } from './components/lab';
import { RulesGate } from './SecurityRules';
import { listChallenges, securityKeys } from './security.api';

const KIND = {
  logs: 'Read the logs',
  code_review: 'Review code',
  flags: 'Solve puzzles',
  phishing: 'Spot the phish',
} as const;

function Challenges() {
  const q = useQuery({
    queryKey: securityKeys.list,
    queryFn: ({ signal }) => listChallenges(signal),
  });
  if (q.isPending) return <ListSkeleton rows={3} label="Loading the challenges" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.items.length === 0)
    return (
      <EmptyState
        title="No challenges yet"
        description="Your instructor has not published a Security Lab challenge yet."
      />
    );
  return (
    <ItemList>
      {q.data.items.map((c) => (
        <ItemRow
          key={c.id}
          title={c.title}
          tag={KIND[c.kind]}
          meta={[
            ['Best score', c.bestScore === null ? 'none yet' : `${c.bestScore} of 100`],
            ...(c.kind === 'flags'
              ? []
              : [['Attempts left', `${c.attemptsLeft} of ${c.attemptsCap}`] as const]),
          ]}
          action={{ to: `/ailab/security/${c.id}`, label: 'Open', name: `Open ${c.title}` }}
        />
      ))}
    </ItemList>
  );
}

/** The Security Lab: the rules of engagement first, then the challenges. */
export function SecurityHomePage() {
  const status = useQuery({
    queryKey: ailabKeys.status,
    queryFn: ({ signal }) => getStatus(signal),
  });
  if (status.isPending) return <ListSkeleton rows={4} label="Loading the Security Lab" />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  return (
    <div className="space-y-6">
      <LabHeader
        domain="security"
        back={{ to: '/ailab', label: 'AI Skills Lab' }}
        title="Cyber Security & Ethical Hacking"
        description="The Security Lab: read logs, review code and solve puzzles. Everything is simulated and works offline on your own computer."
      />
      {!status.data.enabled ? (
        <Alert tone="info">
          AI Skills Lab is not switched on for your college yet. Ask an administrator.
        </Alert>
      ) : (
        <RulesGate>
          <Challenges />
        </RulesGate>
      )}
    </div>
  );
}
