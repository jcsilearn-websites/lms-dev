import type { ReviewQueueQuery } from '@lms/backend/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../shared/ui/button';
import { Badge, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { reviewQueue, teachingOptions, trainerKeys } from './trainer.api';
import { when } from './words';

/** Everything in the caller's courses that waits for a person, oldest first. */
export function QueuePage() {
  const [filters, setFilters] = useState<ReviewQueueQuery>({});
  const options = useQuery({
    queryKey: trainerKeys.options,
    queryFn: ({ signal }) => teachingOptions(signal),
  });
  const queue = useInfiniteQuery({
    queryKey: trainerKeys.queue(filters),
    queryFn: ({ pageParam, signal }) => reviewQueue(filters, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = queue.data?.pages.flatMap((p) => p.items) ?? [];
  const graded = filters.state === 'graded';
  const set = (patch: Partial<Record<'state' | 'batchId' | 'itemId', string>>) =>
    setFilters((f) => {
      const next: Record<string, string> = { ...f, ...patch } as Record<string, string>;
      for (const [k, v] of Object.entries(next)) if (!v) delete next[k];
      return next as ReviewQueueQuery;
    });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Grading queue"
        description="Written and spoken answers from your courses that a person marks. The oldest is first."
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Status"
          value={filters.state ?? ''}
          onChange={(e) => set({ state: e.target.value })}
        >
          <option value="">Waiting for a grade</option>
          <option value="graded">Already graded</option>
        </Select>
        <Select
          label="Batch"
          value={filters.batchId ?? ''}
          onChange={(e) => set({ batchId: e.target.value })}
        >
          <option value="">All my learners</option>
          {options.data?.batches.map((b) => (
            <option key={b.batchId} value={b.batchId}>
              {b.programTitle}: {b.name}
            </option>
          ))}
        </Select>
        <Select
          label="Assessment"
          value={filters.itemId ?? ''}
          onChange={(e) => set({ itemId: e.target.value })}
        >
          <option value="">All assessments</option>
          {options.data?.assessments.map((a) => (
            <option key={a.itemId} value={a.itemId}>
              {a.courseTitle}: {a.title}
            </option>
          ))}
        </Select>
      </div>
      {queue.isPending ? (
        <ListSkeleton rows={5} label="Loading the queue" />
      ) : queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={graded ? 'Nothing graded yet' : 'Nothing is waiting for you'}
          description="Answers appear here when learners hand in work that a person marks."
        />
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li
              key={r.attemptId}
              className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="break-words font-semibold">{r.learnerName}</p>
                <p className="break-words text-sm text-muted-foreground">
                  {r.courseTitle} · {r.title} · attempt {r.attemptNo}
                </p>
                {r.submittedAt && (
                  <p className="text-xs text-muted-foreground">Handed in {when(r.submittedAt)}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone={graded ? 'success' : 'warning'}>
                  {graded ? 'Graded' : `${r.pendingManual} to grade`}
                </Badge>
                <Link
                  to={`/trainer/attempts/${r.offeringId}/${r.attemptId}` as '/'}
                  className="inline-flex min-h-11 items-center rounded-md border border-input px-4 text-sm font-semibold"
                  aria-label={`Open the attempt of ${r.learnerName}`}
                >
                  Open
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      {queue.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            loading={queue.isFetchingNextPage}
            onClick={() => void queue.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}
