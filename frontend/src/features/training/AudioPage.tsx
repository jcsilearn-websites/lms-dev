import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Card, PageHeader } from '../../shared/ui/layout';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { keys, recordingStatus } from './training.api';

// Read only: what the college holds of spoken answers and how it goes away. Nothing is deleted from here.

export function AudioPage() {
  const q = useQuery({
    queryKey: keys.recordings,
    queryFn: ({ signal }) => recordingStatus(signal),
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Spoken answers"
        description="Recordings are personal data. This page shows how many are held; it deletes nothing."
      />
      {q.isPending ? (
        <ListSkeleton rows={3} label="Loading the counts" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {(
            [
              ['Held and playable', q.data.kept],
              ['Upload not finished', q.data.waitingForUpload],
              ['Waiting to be deleted', q.data.waitingForRemoval],
              ['Deleted with an erased person', q.data.removed.erased],
              ['Deleted: refused file', q.data.removed.rejected],
              ['Deleted: never used', q.data.removed.abandoned],
            ] as const
          ).map(([name, value]) => (
            <div key={name} className="card p-4">
              <dt className="text-sm text-muted-foreground">{name}</dt>
              <dd className="text-2xl font-bold">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <Card title="How long they are kept">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>A recording that is part of an answer is kept as the learner's academic record.</li>
          <li>An upload that was never finished is given up on after a day.</li>
          <li>A take that was replaced by a later one is deleted after the exam is handed in.</li>
          <li>
            When a person is erased, their recordings are deleted with the rest of their data.
          </li>
          <li>Every time somebody listens to a recording it is written to the audit log.</li>
        </ul>
        <p className="mt-3 flex flex-wrap gap-4 text-sm font-semibold">
          <Link to={'/privacy/erasure' as '/'} className="text-primary underline">
            Erasure requests
          </Link>
          <Link to={'/audit' as '/'} className="text-primary underline">
            Audit log
          </Link>
        </p>
      </Card>
    </div>
  );
}
