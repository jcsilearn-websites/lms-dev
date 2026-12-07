import type {
  BoardPage,
  CertificateDto,
  LeaderboardPreference,
  MyBoards,
  MyProgramDetail,
  MyPrograms,
  MyRewards,
  MySkills,
  Recommendations,
} from '@lms/backend/contracts';
import { api } from '../../shared/api/client';

// The learner's training screens: programs, skills, XP, leaderboards, recommendations, certificates. Types only from the backend.

export type CertificateDownload = { url: string; expiresAt: string; fileName: string };
export type BoardKind = 'batch' | 'program';
export type BoardPeriod = 'week' | 'all';

export const learningKeys = {
  programs: ['learning', 'programs'] as const,
  program: (id: string) => ['learning', 'program', id] as const,
  skills: (id: string) => ['learning', 'skills', id] as const,
  recommendations: (id: string) => ['learning', 'recommendations', id] as const,
  rewards: ['learning', 'rewards'] as const,
  boards: ['learning', 'boards'] as const,
  board: (kind: BoardKind, id: string, period: BoardPeriod) =>
    ['learning', 'board', kind, id, period] as const,
  preference: ['learning', 'preference'] as const,
  certificates: ['learning', 'certificates'] as const,
};

export const myPrograms = (signal?: AbortSignal) => api<MyPrograms>('/me/programs', { signal });
export const myProgram = (id: string, signal?: AbortSignal) =>
  api<MyProgramDetail>(`/me/programs/${id}`, { signal });
export const mySkills = (id: string, signal?: AbortSignal) =>
  api<MySkills>(`/me/programs/${id}/skills`, { signal });
export const myRecommendations = (id: string, signal?: AbortSignal) =>
  api<Recommendations>(`/me/programs/${id}/recommendations`, { signal });
export const myRewards = (signal?: AbortSignal) => api<MyRewards>('/me/rewards', { signal });
export const myBoards = (signal?: AbortSignal) => api<MyBoards>('/me/leaderboards', { signal });
export const boardPage = (
  kind: BoardKind,
  id: string,
  period: BoardPeriod,
  after: number | undefined,
  signal?: AbortSignal,
) => api<BoardPage>(`/leaderboards/${kind}/${id}`, { query: { period, after, limit: 25 }, signal });
export const getPreference = (signal?: AbortSignal) =>
  api<LeaderboardPreference>('/me/leaderboard-preference', { signal });
export const setPreference = (showName: boolean) =>
  api<LeaderboardPreference>('/me/leaderboard-preference', { method: 'PUT', body: { showName } });
export const myCertificates = (after: string | undefined, signal?: AbortSignal) =>
  api<{ items: CertificateDto[]; nextCursor: string | null }>('/me/certificates', {
    query: { after },
    signal,
  });
export const certificateDownload = (id: string) =>
  api<CertificateDownload>(`/me/certificates/${id}/download`);
