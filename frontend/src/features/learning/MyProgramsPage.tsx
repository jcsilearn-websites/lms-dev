import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ProgressBar } from '../progress/ProgressBar';
import { learningKeys, myPrograms } from './learning.api';
import { day, share } from './words';

/** The training programs I am enrolled in. */
export function MyProgramsPage() {
  const list = useQuery({
    queryKey: learningKeys.programs,
    queryFn: ({ signal }) => myPrograms(signal),
  });
  return (
    <div className="max-w-[70rem]">
      <PageHeader
        label="Study"
        title="My programs"
        description="The training programs you are enrolled in."
      />
      {list.isPending ? (
        <ListSkeleton rows={3} label="Loading your programs" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          title="You are not in a program yet"
          description="When your college adds you to a training batch, the program appears here."
        />
      ) : (
        <ul aria-label="My programs" className="card divide-y divide-rule-soft px-4">
          {list.data.items.map((p) => (
            <li key={p.programId} className="py-4">
              <h2 className="text-[1.3125rem] text-navy-deep">
                <Link
                  to={`/learn/programs/${p.programId}` as '/'}
                  className="inline-flex min-h-11 items-center text-link underline"
                >
                  {p.title}
                </Link>
              </h2>
              <p className="mb-3 text-sm text-muted-foreground">
                {p.batchName}, from {day(p.startDate)}, {p.durationWeeks} weeks
              </p>
              <ProgressBar
                percent={share(p.done, p.total)}
                label={`Progress in ${p.title}`}
                detail={`${p.done} of ${p.total} required items`}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
