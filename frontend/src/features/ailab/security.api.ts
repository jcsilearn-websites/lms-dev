import type {
  DataAnswerKey,
  DataLeaderboard,
  SecurityAttemptList,
  SecurityAttemptResponse,
  SecurityChallengeDetail,
  SecurityChallengeList,
  SecurityFlagResponse,
  SecurityManagedChallenge,
  SecurityManagedList,
  SecurityRules,
} from '@lms/backend/contracts';
import { api, downloadFile } from '../../shared/api/client';

// AI Skills Lab, part 4: the Security Lab. Types only from the backend contracts. Everything here is simulated and offline.

export const securityKeys = {
  rules: ['ailab', 'security', 'rules'] as const,
  list: ['ailab', 'security', 'list'] as const,
  challenge: (id: string) => ['ailab', 'security', 'challenge', id] as const,
  attempts: (id: string) => ['ailab', 'security', 'attempts', id] as const,
  board: (id: string) => ['ailab', 'security', 'board', id] as const,
  manageList: ['ailab', 'security', 'manage'] as const,
};

/** The limits the server states; `security.test.tsx` pins them equal to SECURITY_LIMITS. */
export const FLAG_WRONG_LIMIT = 10;
export const FLAG_LOCK_MINUTES = 15;

export const getRules = (signal?: AbortSignal) =>
  api<SecurityRules>('/ailab/security/rules', { signal });
export const acceptRules = (version: number) =>
  api<SecurityRules>('/ailab/security/rules', { method: 'POST', body: { version } });

export const listChallenges = (signal?: AbortSignal) =>
  api<SecurityChallengeList>('/ailab/security/challenges', { signal });
export const getChallenge = (id: string, signal?: AbortSignal) =>
  api<SecurityChallengeDetail>(`/ailab/security/challenges/${id}`, { signal });
export const getAttempts = (id: string, signal?: AbortSignal) =>
  api<SecurityAttemptList>(`/ailab/security/challenges/${id}/attempts`, { signal });
export const getBoard = (id: string, signal?: AbortSignal) =>
  api<DataLeaderboard>(`/ailab/security/challenges/${id}/leaderboard`, { signal });
export const submitAttempt = (
  id: string,
  body: { answers: Record<string, string>; requestKey: string },
) =>
  api<SecurityAttemptResponse>(`/ailab/security/challenges/${id}/attempts`, {
    method: 'POST',
    body,
  });
export const submitFlag = (id: string, puzzleId: string, flag: string) =>
  api<SecurityFlagResponse>(`/ailab/security/challenges/${id}/flags/${puzzleId}`, {
    method: 'POST',
    body: { flag },
  });

/** The browser's own download of one of the member's files (the bytes are generated for them, never stored). */
export const downloadSecurityFile = (id: string, name: string) =>
  downloadFile(`/ailab/security/challenges/${id}/files/${name}`, name);
export const downloadSecurityZip = (id: string, fileName: string) =>
  downloadFile(`/ailab/security/challenges/${id}/files.zip`, fileName);

// staff
export const managedList = (signal?: AbortSignal) =>
  api<SecurityManagedList>('/ailab/manage/security/challenges', { signal });
export const installChallenge = (key: string) =>
  api<SecurityManagedChallenge>('/ailab/manage/security/challenges', {
    method: 'POST',
    body: { key },
  });
export const patchChallenge = (
  id: string,
  body: {
    title?: string;
    brief?: string;
    attemptsCap?: number;
    status?: 'draft' | 'published' | 'archived';
  },
) =>
  api<SecurityManagedChallenge>(`/ailab/manage/security/challenges/${id}`, {
    method: 'PATCH',
    body,
  });
export const getAnswerKey = (id: string, memberId: string) =>
  api<DataAnswerKey>(`/ailab/manage/security/challenges/${id}/members/${memberId}/answer-key`);
