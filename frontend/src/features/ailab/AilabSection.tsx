import type { QueryClient } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { type ComponentType, lazy, Suspense } from 'react';
import { RequireLearner } from '../../app/RequireLearner';
import { EmptyState, ListSkeleton } from '../../shared/ui/states';
import { curriculumKeys, getCareerPath } from '../curriculum/curriculum.api';
import { ailabKeys, getStatus } from './ailab.api';
import {
  dataKeys,
  getChallenge as getDataChallenge,
  listChallenges as listDataChallenges,
} from './data.api';
import { getProgress, progressKeys } from './progress.api';
import { getChallenge, getHistory, promptKeys } from './prompt.api';
import { getChallenge as getSecurityChallenge, securityKeys } from './security.api';

// AI Skills Lab behind ONE route of the entry chunk: every page is a chunk of its own.

const chunks = {
  home: () => import('./AilabHomePage').then((m) => ({ default: m.AilabHomePage })),
  llm: () => import('./LlmLabPage').then((m) => ({ default: m.LlmLabPage })),
  manage: () => import('./ManagePage').then((m) => ({ default: m.ManagePage })),
  prompt: () => import('./PromptArenaPage').then((m) => ({ default: m.PromptArenaPage })),
  challenge: () =>
    import('./PromptChallengePage').then((m) => ({ default: m.PromptChallengePage })),
  data: () => import('./DataHomePage').then((m) => ({ default: m.DataHomePage })),
  dataChallenge: () =>
    import('./DataChallengePage').then((m) => ({ default: m.DataChallengePage })),
  dataManage: () => import('./DataManagePage').then((m) => ({ default: m.DataManagePage })),
  security: () => import('./SecurityHomePage').then((m) => ({ default: m.SecurityHomePage })),
  securityChallenge: () =>
    import('./SecurityChallengePage').then((m) => ({ default: m.SecurityChallengePage })),
  securityManage: () =>
    import('./SecurityManagePage').then((m) => ({ default: m.SecurityManagePage })),
  path: () => import('../curriculum/CareerPathPage').then((m) => ({ default: m.CareerPathPage })),
  summary: () => import('./SummaryPage').then((m) => ({ default: m.SummaryPage })),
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
  if (second === 'path') return third ? null : 'path';
  if (second === 'manage') {
    if (third === 'prompt') return 'promptManage';
    if (third === 'data') return 'dataManage';
    if (third === 'security') return 'securityManage';
    if (third === 'summary') return 'summary';
    return third ? null : second;
  }
  if (second === 'prompt') return !third ? 'prompt' : fourth ? null : 'challenge';
  if (second === 'data') return !third ? 'data' : fourth ? null : 'dataChallenge';
  if (second === 'security') return !third ? 'security' : fourth ? null : 'securityChallenge';
  return null;
}

/** The router's loader: the page's code and its first data are asked for at once. Never awaited. */
export function preload(qc: QueryClient, path: string): void {
  const name = pageFor(path);
  if (!name) return;
  chunks[name]().catch(() => {});
  if (name === 'path')
    void qc.prefetchQuery({
      queryKey: curriculumKeys.path,
      queryFn: ({ signal }) => getCareerPath(signal),
      staleTime: 10_000,
    });
  if (
    name === 'home' ||
    name === 'llm' ||
    name === 'prompt' ||
    name === 'challenge' ||
    name === 'data' ||
    name === 'dataChallenge' ||
    name === 'security' ||
    name === 'securityChallenge'
  )
    void qc.prefetchQuery({
      queryKey: ailabKeys.status,
      queryFn: ({ signal }) => getStatus(signal),
      staleTime: 10_000,
    });
  // the challenge pages' own data is asked for with the status, not after it (a request chain of three cost mobile Lighthouse points)
  const id = path.split('/').filter(Boolean)[2] ?? '';
  if (name === 'challenge') {
    void qc.prefetchQuery({
      queryKey: promptKeys.challenge(id),
      queryFn: ({ signal }) => getChallenge(id, signal),
      staleTime: 10_000,
    });
    void qc.prefetchQuery({
      queryKey: promptKeys.history(id),
      queryFn: ({ signal }) => getHistory(id, signal),
      staleTime: 10_000,
    });
  }
  if (name === 'home')
    void qc.prefetchQuery({
      queryKey: progressKeys.mine,
      queryFn: ({ signal }) => getProgress(signal),
      staleTime: 10_000,
    });
  if (name === 'dataChallenge')
    void qc.prefetchQuery({
      queryKey: dataKeys.challenge(id),
      queryFn: ({ signal }) => getDataChallenge(id, signal),
      staleTime: 10_000,
    });
  if (name === 'securityChallenge')
    void qc.prefetchQuery({
      queryKey: securityKeys.challenge(id),
      queryFn: ({ signal }) => getSecurityChallenge(id, signal),
      staleTime: 10_000,
    });
  if (name === 'data')
    void qc.prefetchQuery({
      queryKey: dataKeys.list,
      queryFn: ({ signal }) => listDataChallenges(signal),
      staleTime: 10_000,
    });
}

export function AilabSection() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const name = pageFor(path);
  if (!name) return <EmptyState title="This page does not exist" />;
  const Page = pages[name];
  const body = (
    <Suspense fallback={<ListSkeleton rows={6} />}>
      <Page />
    </Suspense>
  );
  // the practice pages are the learner's; the staff pages (manage, summary) stay open to whoever the API lets in
  const staffPage = name === 'manage' || name === 'summary' || name.endsWith('Manage');
  return staffPage ? body : <RequireLearner>{body}</RequireLearner>;
}
