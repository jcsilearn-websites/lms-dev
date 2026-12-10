import type { Progress, Summary } from '@lms/backend/contracts';
import { api } from '../../shared/api/client';

// AI Skills Lab part 4b: the learner's progress and the staff summary. Types only from the backend contracts.

export const progressKeys = {
  mine: ['ailab', 'progress'] as const,
  summary: ['ailab', 'summary'] as const,
};
export const getProgress = (signal?: AbortSignal) => api<Progress>('/ailab/progress', { signal });
export const getSummary = (signal?: AbortSignal) =>
  api<Summary>('/ailab/manage/summary', { signal });

/** the words for a level: a LAB level, never "certified" */
export const LEVEL_WORDS = {
  not_started: 'Not started',
  aware: 'Aware',
  practitioner: 'Practitioner',
  proven: 'Proven',
} as const;
