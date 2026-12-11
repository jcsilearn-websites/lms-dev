import type { QueryClient } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { type ComponentType, lazy, Suspense } from 'react';
import { EmptyState, ListSkeleton } from '../../shared/ui/states';
import { usePermissions } from '../auth/useMe';
import { curriculumKeys, getCurriculumView } from '../curriculum/curriculum.api';
import {
  badges,
  batch,
  batches,
  certificates,
  keys,
  program,
  programs,
  recordingStatus,
  skills,
  xpRules,
} from './training.api';

// The administrator's training area behind ONE route of the entry chunk; every page is a chunk of its own.
// Which permission a page needs only decides what is SHOWN: the API checks every request.

const chunks = {
  programs: () => import('./ProgramsPage').then((m) => ({ default: m.ProgramsPage })),
  program: () => import('./ProgramPage').then((m) => ({ default: m.ProgramPage })),
  batch: () => import('./BatchPage').then((m) => ({ default: m.BatchPage })),
  skills: () => import('./SkillsPage').then((m) => ({ default: m.SkillsPage })),
  rewards: () => import('./RewardsPage').then((m) => ({ default: m.RewardsPage })),
  certificates: () => import('./CertificatesPage').then((m) => ({ default: m.CertificatesPage })),
  analytics: () => import('./AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
  audio: () => import('./AudioPage').then((m) => ({ default: m.AudioPage })),
  curriculum: () =>
    import('../curriculum/CurriculumPage').then((m) => ({ default: m.CurriculumPage })),
  unlock: () => import('./UnlockPage').then((m) => ({ default: m.UnlockPage })),
};
type Name = keyof typeof chunks;
const pages = Object.fromEntries(
  Object.entries(chunks).map(([name, load]) => [name, lazy(load)]),
) as unknown as Record<Name, ComponentType>;

const NEEDS: Partial<Record<Name, string>> = {
  programs: 'training.read',
  program: 'training.read',
  batch: 'training.read',
  skills: 'training.read',
  rewards: 'reward.manage',
  certificates: 'certificate.read',
  analytics: 'training.read',
  audio: 'privacy.erasure.approve',
  curriculum: 'training.manage',
};

function pageFor(path: string): { name: Name; id: string } | null {
  const [, second, third] = path.split('/').filter(Boolean);
  if (!second) return { name: 'programs', id: '' };
  if (second === 'programs' && third) return { name: 'program', id: third };
  if (second === 'batches' && third) return { name: 'batch', id: third };
  if (second === 'unlock' && third) return { name: 'unlock', id: third };
  if (
    second === 'skills' ||
    second === 'rewards' ||
    second === 'certificates' ||
    second === 'analytics' ||
    second === 'audio' ||
    second === 'curriculum'
  )
    return { name: second, id: '' };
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
  const list = <T,>(queryKey: readonly unknown[], queryFn: (signal: AbortSignal) => Promise<T>) =>
    void qc.prefetchInfiniteQuery({
      queryKey,
      queryFn: ({ signal }) => queryFn(signal),
      initialPageParam: undefined as string | undefined,
    });
  const { name, id } = page;
  if (name === 'programs') list(keys.programs, (s) => programs(undefined, s));
  if (name === 'program') {
    // all that does not depend on the program itself, together with it
    get(keys.program(id), (s) => program(id, s));
    get(keys.skills, (s) => skills(undefined, s));
    list(keys.batches(id), (s) => batches(id, undefined, s));
  }
  if (name === 'batch') get(keys.batch(id), (s) => batch(id, s));
  if (name === 'skills') get(keys.skills, (s) => skills(undefined, s));
  if (name === 'rewards') {
    get(keys.xp, xpRules);
    get(keys.badges, badges);
  }
  if (name === 'certificates') list(keys.certificates(''), (s) => certificates('', undefined, s));
  if (name === 'analytics') get(['training', 'programs', 'pick'], (s) => programs(undefined, s));
  if (name === 'audio') get(keys.recordings, recordingStatus);
  if (name === 'curriculum') get(curriculumKeys.manage, getCurriculumView);
}

export function TrainingSection() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { me, has } = usePermissions();
  const page = pageFor(path);
  if (!page) return <EmptyState title="This page does not exist" />;
  const needs = NEEDS[page.name];
  if (me && needs && !has(needs))
    return (
      <EmptyState
        title="You do not have access to this page"
        description="Ask an administrator of your college if you need it."
      />
    );
  const Page = pages[page.name];
  return (
    <Suspense fallback={<ListSkeleton rows={6} />}>
      <Page />
    </Suspense>
  );
}
