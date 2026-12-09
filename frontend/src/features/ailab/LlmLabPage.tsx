import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { PageHeader } from '../../shared/ui/layout';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';

const RagLab = lazy(() => import('./RagLab').then((m) => ({ default: m.RagLab })));
const SamplingLab = lazy(() => import('./SamplingLab').then((m) => ({ default: m.SamplingLab })));

const TABS = [
  { id: 'rag', label: 'RAG Lab' },
  { id: 'sampling', label: 'Sampling Lab' },
] as const;

/** The LLM Lab: two tabs, each its own chunk. */
export function LlmLabPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('rag');
  const status = useQuery({
    queryKey: ailabKeys.status,
    queryFn: ({ signal }) => getStatus(signal),
  });
  if (status.isPending) return <ListSkeleton rows={4} label="Loading the LLM Lab" />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  if (!status.data.enabled)
    return (
      <div className="space-y-4">
        <PageHeader title="LLM Lab" />
        <Alert tone="info">
          AI Skills Lab is not switched on for your college yet. Ask an administrator.
        </Alert>
      </div>
    );
  const { callsUsedToday, dailyCallsPerMember } = status.data;
  return (
    <div className="space-y-6">
      <PageHeader
        title="LLM Lab"
        description="Evaluating a retrieval setup uses no AI calls. Asking a question or sampling does."
      />
      <p className="text-sm" role="status">
        AI calls used today: {callsUsedToday} of {dailyCallsPerMember}
      </p>
      <div role="tablist" aria-label="LLM Lab" className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className="tab"
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
                setTab(tab === 'rag' ? 'sampling' : 'rag');
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        <Suspense fallback={<ListSkeleton rows={4} />}>
          {tab === 'rag' ? <RagLab /> : <SamplingLab />}
        </Suspense>
      </div>
    </div>
  );
}
