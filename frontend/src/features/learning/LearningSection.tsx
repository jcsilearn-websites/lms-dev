import type { QueryClient } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { type ComponentType, lazy, Suspense } from 'react';
import { RequireLearner } from '../../app/RequireLearner';
import { EmptyState, ListSkeleton } from '../../shared/ui/states';
import {
  boardPage,
  getPreference,
  learningKeys,
  myBoards,
  myCertificates,
  myProgram,
  myPrograms,
  myRecommendations,
  myRewards,
  mySkills,
} from './learning.api';

// The learner's training area behind ONE route of the entry chunk: every page is still a chunk of its own, but its name and its
// list of files live here, not in what the sign-in page downloads.

const chunks = {
  programs: () => import('./MyProgramsPage').then((m) => ({ default: m.MyProgramsPage })),
  program: () => import('./ProgramPage').then((m) => ({ default: m.ProgramPage })),
  achievements: () => import('./AchievementsPage').then((m) => ({ default: m.AchievementsPage })),
  leaderboards: () => import('./LeaderboardsPage').then((m) => ({ default: m.LeaderboardsPage })),
  certificates: () => import('./CertificatesPage').then((m) => ({ default: m.CertificatesPage })),
  verify: () => import('./VerifyPage').then((m) => ({ default: m.VerifyPage })),
};
type Name = keyof typeof chunks;
const pages = Object.fromEntries(
  Object.entries(chunks).map(([name, load]) => [name, lazy(load)]),
) as unknown as Record<Name, ComponentType>;

function pageFor(path: string): { name: Name; id: string } | null {
  const [first, second, third] = path.split('/').filter(Boolean);
  if (first === 'verify') return { name: 'verify', id: '' };
  if (!second) return { name: 'programs', id: '' };
  if (second === 'programs' && third) return { name: 'program', id: third };
  if (second === 'achievements' || second === 'leaderboards' || second === 'certificates')
    return { name: second, id: '' };
  return null;
}

/**
 * The router's loader: the page's code and its data are asked for AT ONCE. Never awaited; a failure is the page's to show.
 * The keys and functions are the ones the pages use, so a page finds the answer already there or on its way.
 */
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
  const { name, id } = page;
  if (name === 'programs') get(learningKeys.programs, myPrograms);
  if (name === 'program') {
    get(learningKeys.program(id), (s) => myProgram(id, s));
    get(learningKeys.skills(id), (s) => mySkills(id, s));
    get(learningKeys.recommendations(id), (s) => myRecommendations(id, s));
  }
  if (name === 'achievements') {
    get(learningKeys.rewards, myRewards);
    get(learningKeys.programs, myPrograms);
    get(learningKeys.boards, myBoards);
  }
  if (name === 'certificates' || name === 'achievements')
    void qc.prefetchInfiniteQuery({
      queryKey: learningKeys.certificates,
      queryFn: ({ signal }) => myCertificates(undefined, signal),
      initialPageParam: undefined as string | undefined,
    });
  if (name === 'leaderboards') {
    get(learningKeys.preference, getPreference);
    qc.fetchQuery({ queryKey: learningKeys.boards, queryFn: ({ signal }) => myBoards(signal) })
      .then(({ boards }) => {
        const [first] = boards;
        if (!first) return;
        return qc.prefetchInfiniteQuery({
          queryKey: learningKeys.board(first.kind, first.boardId, 'week'),
          queryFn: ({ signal }) => boardPage(first.kind, first.boardId, 'week', undefined, signal),
          initialPageParam: undefined as number | undefined,
        });
      })
      .catch(() => {});
  }
}

export function LearningSection() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const page = pageFor(path);
  if (!page) return <EmptyState title="This page does not exist" />;
  const Page = pages[page.name];
  const body = (
    <Suspense fallback={<ListSkeleton rows={6} />}>
      <Page />
    </Suspense>
  );
  // the public check of a certificate is for anyone; everything else here is the learner's own
  return page.name === 'verify' ? body : <RequireLearner>{body}</RequireLearner>;
}
