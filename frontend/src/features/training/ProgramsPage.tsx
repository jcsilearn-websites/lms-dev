import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { usePermissions } from '../auth/useMe';
import { field, LoadMore, useWrite } from './parts';
import { createProgram, keys, programs } from './training.api';

export function ProgramsPage() {
  const { has } = usePermissions();
  const navigate = useNavigate();
  const list = useInfiniteQuery({
    queryKey: keys.programs,
    queryFn: ({ pageParam, signal }) => programs(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  // one key per intended program: a repeat of the same submission is the same program
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const create = useWrite(
    async (body: { code: string; title: string }) => {
      const made = await createProgram({ ...body, requestKey });
      setRequestKey(crypto.randomUUID());
      await navigate({ to: `/training/programs/${made.id}` as '/' });
    },
    'Program created.',
    [keys.programs],
  );
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Training programs"
        description="A program is stages of courses with completion rules. Learners join it through a batch."
      />
      {list.isPending ? (
        <ListSkeleton rows={4} label="Loading programs" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="No programs yet" description="Create the first one below." />
      ) : (
        <ul className="space-y-2">
          {rows.map((p) => (
            <li key={p.id} className="card flex flex-wrap items-center justify-between gap-2 p-4">
              <div className="min-w-0">
                <Link
                  to={`/training/programs/${p.id}` as '/'}
                  className="break-words font-semibold text-primary underline"
                >
                  {p.title}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {p.code} · {p.stageCount} stages · {p.batchCount} batches · {p.durationWeeks}{' '}
                  weeks
                </p>
              </div>
              <Badge tone={p.status === 'active' ? 'success' : 'neutral'}>{p.status}</Badge>
            </li>
          ))}
        </ul>
      )}
      <LoadMore list={list} />
      {has('training.manage') && (
        <Card title="New program">
          <form
            className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate({
                code: field(e.currentTarget, 'code').toUpperCase(),
                title: field(e.currentTarget, 'title'),
              });
            }}
          >
            <Field label="Code" name="code" required maxLength={30} />
            <Field label="Title" name="title" required maxLength={200} />
            <Button type="submit" variant="accent" loading={create.isPending}>
              Create program
            </Button>
          </form>
          {create.isError && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {describeError(create.error)}
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
