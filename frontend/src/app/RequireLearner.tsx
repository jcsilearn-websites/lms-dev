import { Navigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ListSkeleton } from '../shared/ui/states';
import { useCapabilities } from './capabilities';

/**
 * A page that only makes sense for someone who takes part in a course as a learner (achievements, programs, practice labs).
 * Anyone else who opens its address, by a bookmark or an old link, lands on their home page. This is a courtesy: the API still
 * decides what each person may read.
 */
export function RequireLearner({ children }: { children: ReactNode }) {
  const caps = useCapabilities();
  if (!caps.ready) return <ListSkeleton rows={4} />;
  if (!caps.learns) return <Navigate to="/" replace />;
  return children;
}
