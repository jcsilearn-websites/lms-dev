import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Alert } from '../../shared/ui/alert';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';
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
    <ul className="grid gap-4 sm:grid-cols-2">
      {q.data.items.map((c) => (
        <li key={c.id}>
          <Card className="h-full">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-semibold">{c.title}</h2>
              <Badge>{KIND[c.kind]}</Badge>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {c.kind === 'flags'
                ? `Best score: ${c.bestScore ?? 'none yet'}`
                : `${c.attemptsLeft} of ${c.attemptsCap} attempts left. Best score: ${c.bestScore ?? 'none yet'}`}
            </p>
            <Link
              to={`/ailab/security/${c.id}` as '/'}
              className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary underline"
            >
              Open {c.title}
            </Link>
          </Card>
        </li>
      ))}
    </ul>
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
      <PageHeader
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
