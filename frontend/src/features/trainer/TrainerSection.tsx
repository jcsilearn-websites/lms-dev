import type { QueryClient } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { type ComponentType, lazy, Suspense } from 'react';
import { EmptyState, ListSkeleton } from '../../shared/ui/states';
import { reviewQueue, script, teachingOptions, trainerKeys } from './trainer.api';

// The trainer's area behind ONE route of the entry chunk; every page is a chunk of its own.

const chunks = {
  queue: () => import('./QueuePage').then((m) => ({ default: m.QueuePage })),
  attempt: () => import('./AttemptPage').then((m) => ({ default: m.AttemptPage })),
  batches: () => import('./BatchesPage').then((m) => ({ default: m.BatchesPage })),
  import: () => import('./ImportPage').then((m) => ({ default: m.ImportPage })),
};
type Name = keyof typeof chunks;
const pages = Object.fromEntries(
  Object.entries(chunks).map(([name, load]) => [name, lazy(load)]),
) as unknown as Record<Name, ComponentType>;

function pageFor(path: string): { name: Name; ids: string[] } | null {
  const [, second, ...ids] = path.split('/').filter(Boolean);
  if (!second) return { name: 'queue', ids: [] };
  if (second === 'attempts' && ids.length === 2) return { name: 'attempt', ids };
  if (second === 'batches') return { name: 'batches', ids };
  if (second === 'import' && ids.length >= 1) return { name: 'import', ids };
  return null;
}

/** The router's loader: code and first data at once. Never awaited; a failure is the page's to show. */
export function preload(qc: QueryClient, path: string): void {
  const page = pageFor(path);
  if (!page) return;
  chunks[page.name]().catch(() => {});
  const get = <T,>(queryKey: readonly unknown[], queryFn: (signal: AbortSignal) => Promise<T>) =>
    void qc.prefetchQuery({
      queryKey,
      queryFn: ({ signal }) => queryFn(signal),
      staleTime: 10_000,
    });
  if (page.name === 'queue') {
    get(trainerKeys.options, teachingOptions);
    void qc.prefetchInfiniteQuery({
      queryKey: trainerKeys.queue({}),
      queryFn: ({ signal }) => reviewQueue({}, undefined, signal),
      initialPageParam: undefined as string | undefined,
    });
  }
  if (page.name === 'batches') get(trainerKeys.options, teachingOptions);
  if (page.name === 'attempt') {
    const [offeringId = '', attemptId = ''] = page.ids;
    get(trainerKeys.script(offeringId, attemptId), (s) => script(offeringId, attemptId, s));
  }
}

export function TrainerSection() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const page = pageFor(path);
  if (!page) return <EmptyState title="This page does not exist" />;
  const Page = pages[page.name];
  return (
    <Suspense fallback={<ListSkeleton rows={6} />}>
      <Page />
    </Suspense>
  );
}
