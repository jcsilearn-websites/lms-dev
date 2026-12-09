import type {
  PromptCaseInput,
  PromptChallengeDetail,
  PromptChallengeInput,
  PromptChallengePatch,
  PromptChallengeSummary,
  PromptLeaderboard,
  PromptManagedDetail,
  PromptRun,
  PromptRunDetail,
} from '@lms/backend/contracts';
import { api } from '../../shared/api/client';

// AI Skills Lab, part 2: the Prompt Arena. Types only from the backend contracts (a value import would bring TypeBox along).

/** The server estimates a prompt's tokens as ceil(characters / 4); `prompt.test.tsx` pins this equal to PROMPT_LIMITS.charsPerToken. */
export const CHARS_PER_TOKEN = 4;
export const estimateTokens = (text: string) => Math.ceil(text.length / CHARS_PER_TOKEN);

export const promptKeys = {
  list: ['ailab', 'prompt', 'list'] as const,
  challenge: (id: string) => ['ailab', 'prompt', 'challenge', id] as const,
  run: (id: string) => ['ailab', 'prompt', 'run', id] as const,
  history: (id: string) => ['ailab', 'prompt', 'history', id] as const,
  board: (id: string) => ['ailab', 'prompt', 'board', id] as const,
  manageList: ['ailab', 'prompt', 'manage', 'list'] as const,
  manage: (id: string) => ['ailab', 'prompt', 'manage', id] as const,
};

export type RunWithPrompt = PromptRun & { promptText: string };

export const listChallenges = (signal?: AbortSignal) =>
  api<{ items: PromptChallengeSummary[] }>('/ailab/prompt/challenges', { signal });
export const getChallenge = (id: string, signal?: AbortSignal) =>
  api<PromptChallengeDetail>(`/ailab/prompt/challenges/${id}`, { signal });
export const getLeaderboard = (id: string, signal?: AbortSignal) =>
  api<PromptLeaderboard>(`/ailab/prompt/challenges/${id}/leaderboard`, { signal });
export const getHistory = (id: string, signal?: AbortSignal) =>
  api<{ items: RunWithPrompt[]; nextCursor: string | null }>(
    `/ailab/prompt/challenges/${id}/runs`,
    { signal, query: { limit: 20 } },
  );
export const startRun = (id: string, body: { promptText: string; requestKey: string }) =>
  api<{ run: PromptRun }>(`/ailab/prompt/challenges/${id}/runs`, { method: 'POST', body });
export const getRun = (id: string, signal?: AbortSignal) =>
  api<PromptRunDetail>(`/ailab/prompt/runs/${id}`, { signal });

// staff
type CaseInput = PromptCaseInput;
export const managedList = (signal?: AbortSignal) =>
  api<{
    items: {
      id: string;
      kind: 'transform' | 'defend';
      title: string;
      status: string;
      caseCount: number;
      hasRuns: boolean;
    }[];
  }>('/ailab/manage/prompt/challenges', { signal });
export const managedGet = (id: string, signal?: AbortSignal) =>
  api<PromptManagedDetail>(`/ailab/manage/prompt/challenges/${id}`, { signal });
export const createChallenge = (body: PromptChallengeInput) =>
  api<PromptManagedDetail>('/ailab/manage/prompt/challenges', { method: 'POST', body });
export const patchChallenge = (id: string, body: PromptChallengePatch) =>
  api<PromptManagedDetail>(`/ailab/manage/prompt/challenges/${id}`, { method: 'PATCH', body });
export const deleteChallenge = (id: string) =>
  api<void>(`/ailab/manage/prompt/challenges/${id}`, { method: 'DELETE' });
export const addCase = (id: string, body: CaseInput) =>
  api<PromptManagedDetail>(`/ailab/manage/prompt/challenges/${id}/cases`, {
    method: 'POST',
    body,
  });
export const patchCase = (caseId: string, body: Partial<CaseInput>) =>
  api<PromptManagedDetail>(`/ailab/manage/prompt/cases/${caseId}`, { method: 'PATCH', body });
export const deleteCase = (caseId: string) =>
  api<void>(`/ailab/manage/prompt/cases/${caseId}`, { method: 'DELETE' });
export const tryReference = (id: string, body: { promptText: string; requestKey: string }) =>
  api<{ run: PromptRun }>(`/ailab/manage/prompt/challenges/${id}/try`, { method: 'POST', body });
export const duplicateChallenge = (id: string) =>
  api<PromptManagedDetail>(`/ailab/manage/prompt/challenges/${id}/duplicate`, { method: 'POST' });
