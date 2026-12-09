import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Alert } from '../../shared/ui/alert';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';

const DOMAINS = [
  {
    name: 'LLM Lab',
    text: 'Tune a document assistant and see how settings change what it finds. Explore how a model answers the same prompt differently.',
    to: '/ailab/llm',
  },
  {
    name: 'Prompt Arena',
    text: 'Write prompts for set tasks, see them scored on test cases, and learn to defend a model against prompt injection.',
    to: '/ailab/prompt',
  },
  { name: 'Data Challenges', text: 'Answer business questions with Power BI.', to: null },
  { name: 'Security Lab', text: 'Practise spotting and fixing security mistakes.', to: null },
] as const;

/** The four domains. The LLM Lab and the Prompt Arena exist so far. */
export function AilabHomePage() {
  const q = useQuery({ queryKey: ailabKeys.status, queryFn: ({ signal }) => getStatus(signal) });
  if (q.isPending) return <ListSkeleton rows={4} label="Loading AI Skills Lab" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { enabled, canManage } = q.data;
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
      <ul className="grid gap-4 sm:grid-cols-2">
        {DOMAINS.map((d) => (
          <li key={d.name}>
            <Card className="h-full">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg font-semibold">{d.name}</h2>
                {!d.to && <Badge>Coming soon</Badge>}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{d.text}</p>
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
