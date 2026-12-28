import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { cn } from '../../shared/utils/cn';
import { useAfterPaint } from '../../shared/utils/useAfterPaint';
import { ItemStatusBadge } from '../progress/ProgressBar';
import { getMyProgress, progressKeys } from '../progress/progress.api';
import { courseKeys, getOutline } from './courses.api';

/**
 * The course beside a lesson: its modules and items in order, numbered, with the learner's status in words and the
 * current one marked. It is an extra: while it is loading, or when it cannot be read, the lesson stands alone.
 */
export default function Syllabus({ offeringId, itemId }: { offeringId: string; itemId: string }) {
  const later = useAfterPaint(true);
  const outline = useQuery({
    queryKey: courseKeys.outline(offeringId),
    queryFn: ({ signal }) => getOutline(offeringId, signal),
    enabled: later,
  });
  const progress = useQuery({
    queryKey: progressKeys.offering(offeringId),
    queryFn: ({ signal }) => getMyProgress(offeringId, signal),
    staleTime: 30_000,
    enabled: later,
  });
  if (!outline.data) return null;
  const status = new Map(
    progress.data?.participant ? progress.data.items.map((i) => [i.itemId, i.status]) : [],
  );
  // numbered through the whole course
  let before = 0;
  const modules = outline.data.modules.map((m) => {
    const first = before;
    before += m.items.length;
    return { ...m, first };
  });
  return (
    <nav aria-label="Course syllabus" className="min-w-0 self-start border-t-2 border-navy pt-2.5">
      <h2 className="mb-2 text-[1.3125rem] text-navy-deep">Syllabus</h2>
      {modules.map((m) => (
        <div key={m.id} className="mb-3">
          <p className="caps mb-1">{m.title}</p>
          <ol className="divide-y divide-border border-y border-border">
            {m.items.map((i, index) => {
              const current = i.id === itemId;
              const s = status.get(i.id);
              return (
                <li key={i.id} className={cn('flex gap-2.5 px-2', current && 'bg-primary-soft')}>
                  <span className="pt-3 font-mono text-xs text-muted-foreground">
                    {m.first + index + 1}
                  </span>
                  <span className="min-w-0 flex-1 py-1">
                    {i.locked ? (
                      <span className="flex min-h-11 items-center text-sm text-muted-foreground">
                        {i.title} (locked)
                      </span>
                    ) : (
                      <Link
                        to={`/offerings/${offeringId}/items/${i.id}` as '/'}
                        aria-current={current ? 'page' : undefined}
                        className={cn(
                          'flex min-h-11 items-center text-sm',
                          current ? 'font-semibold text-navy-deep' : 'hover:underline',
                        )}
                      >
                        {i.title}
                      </Link>
                    )}
                    {s && <ItemStatusBadge status={s} />}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </nav>
  );
}
