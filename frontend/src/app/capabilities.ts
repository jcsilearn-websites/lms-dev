import { useQuery } from '@tanstack/react-query';
import { usePermissions } from '../features/auth/useMe';
import { courseKeys, listMyCourses } from '../features/courses/courses.api';
import { hostKind } from './host';

/**
 * What a person DOES in this college, derived once from their course participation (the same read as the home page). Permissions
 * stay the source of truth for what they may do; these two only decide which parts of the menu make sense:
 * - `teaches`: instructs or assists in at least one course
 * - `learns`: takes part as a learner in at least one course, OR is an ordinary member not yet placed in any course (a new learner
 *   must still find their programs). Someone who teaches or administers and takes no course as a learner does not.
 * A person can hold both.
 */
export interface Capabilities {
  teaches: boolean;
  learns: boolean;
  /** false while the participation list is still loading */
  ready: boolean;
}

export function capabilitiesOf(
  participations: ReadonlyArray<string | null | undefined>,
  ready = true,
  administers = false,
): Capabilities {
  const teaches = participations.some((p) => p === 'instructor' || p === 'assistant');
  const learner = participations.some((p) => p === 'learner');
  return { teaches, learns: learner || (!teaches && !administers), ready };
}

export function useCapabilities(): Capabilities {
  const { has } = usePermissions();
  const mine = useQuery({
    queryKey: [...courseKeys.mine, 'home'],
    queryFn: ({ signal }) => listMyCourses(undefined, signal),
    enabled: hostKind !== 'admin',
    staleTime: 60_000,
    retryOnMount: false,
  });
  return capabilitiesOf(
    (mine.data?.items ?? []).map((o) => o.myParticipation),
    hostKind === 'admin' || mine.isSuccess || mine.isError,
    has('tenant.manage'),
  );
}
