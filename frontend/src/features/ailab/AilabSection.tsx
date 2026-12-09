import type { QueryClient } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { type ComponentType, lazy, Suspense } from 'react';
import { EmptyState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';

// AI Skills Lab behind ONE route of the entry chunk: every page is a chunk of its own.

const chunks = {
  home: () => import('./AilabHomePage').then((m) => ({ default: m.AilabHomePage })),
  llm: () => import('./LlmLabPage').then((m) => ({ default: m.LlmLabPage })),
  manage: () => import('./ManagePage').then((m) => ({ default: m.ManagePage })),
  prompt: () => import('./PromptArenaPage').then((m) => ({ default: m.PromptArenaPage })),
  challenge: () =>
    import('./PromptChallengePage').then((m) => ({ default: m.PromptChallengePage })),
  promptManage: () => import('./PromptManagePage').then((m) => ({ default: m.PromptManagePage })),
};
type Name = keyof typeof chunks;
const pages = Object.fromEntries(
  Object.entries(chunks).map(([name, load]) => [name, lazy(load)]),
) as unknown as Record<Name, ComponentType>;

function pageFor(path: string): Name | null {
  const [, second, third, fourth] = path.split('/').filter(Boolean);
  if (!second) return 'home';
  if (second === 'llm') return second;
  if (second === 'manage') return third === 'prompt' ? 'promptManage' : third ? null : second;
  if (second === 'prompt') return !third ? 'prompt' : fourth ? null : 'challenge';
  return null;
}

/** The router's loader: the page's code and its first data are asked for at once. Never awaited. */
export function preload(qc: QueryClient, path: string): void {
  const name = pageFor(path);
  if (!name) return;
  chunks[name]().catch(() => {});
  if (name === 'home' || name === 'llm' || name === 'prompt' || name === 'challenge')
    void qc.prefetchQuery({
      queryKey: ailabKeys.status,
      queryFn: ({ signal }) => getStatus(signal),
      staleTime: 10_000,
    });
}

export function AilabSection() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const name = pageFor(path);
  if (!name) return <EmptyState title="This page does not exist" />;
  const Page = pages[name];
  return (
    <Suspense fallback={<ListSkeleton rows={6} />}>
      <Page />
    </Suspense>
  );
}
