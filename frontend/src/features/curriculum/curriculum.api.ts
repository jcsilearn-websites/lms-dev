import type { CareerPath, CurriculumView } from '@lms/backend/contracts';
import { api } from '../../shared/api/client';

export const curriculumKeys = {
  path: ['curriculum', 'path'] as const,
  manage: ['curriculum', 'manage'] as const,
};
export const getCareerPath = (signal?: AbortSignal) =>
  api<CareerPath>('/curriculum/path', { signal });
export const getCurriculumView = (signal?: AbortSignal) =>
  api<CurriculumView>('/curriculum/manage', { signal });
