import type { TrainingBatchDto } from '@lms/backend/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { Button } from '../../shared/ui/button';
import { ConfirmDialog } from '../../shared/ui/dialog';
import { Field } from '../../shared/ui/field';
import { Card, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { usePermissions } from '../auth/useMe';
import { listMembers } from '../members/members.api';
import { IssueCertificateDialog } from './IssueCertificateDialog';
import { field, LoadMore, useWrite } from './parts';
import {
  addTrainer,
  batch,
  enrol,
  keys,
  learners,
  patchBatch,
  removeLearner,
  removeTrainer,
  trainers,
} from './training.api';

/** What migration 0083 does, in one sentence. */
export const REMOVAL_SENTENCE =
  'Removing someone from a batch takes them out only of the classes the batch put them in: a place an administrator gave or changed by hand stays.';

type Person = { membershipId: string; name: string };

export function BatchPage() {
  const id = useRouterState({ select: (s) => s.location.pathname }).split('/')[3] ?? '';
  const q = useQuery({ queryKey: keys.batch(id), queryFn: ({ signal }) => batch(id, signal) });
  const { has } = usePermissions();
  if (q.isPending) return <ListSkeleton rows={6} label="Loading the batch" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const b = q.data;
  const manage = has('training.manage');
  return (
    <div className="space-y-4">
      <Link
        to={`/training/programs/${b.programId}` as '/'}
        className="text-sm font-semibold text-primary underline"
      >
        Back to the program
      </Link>
      <PageHeader title={b.name} description={REMOVAL_SENTENCE} />
      <Details key={`${b.name}-${b.status}-${b.startDate}`} b={b} manage={manage} />
      <Trainers b={b} manage={manage} />
      <Learners b={b} manage={manage} />
    </div>
  );
}

function Details({ b, manage }: { b: TrainingBatchDto; manage: boolean }) {
  const save = useWrite((body: Record<string, unknown>) => patchBatch(b.id, body), 'Batch saved.', [
    keys.batch(b.id),
    keys.batches(b.programId),
  ]);
  return (
    <Card title="Details">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          save.mutate({
            name: field(f, 'name'),
            startDate: field(f, 'startDate'),
            status: field(f, 'status'),
          });
        }}
      >
        <fieldset disabled={!manage} className="grid gap-3 sm:grid-cols-3 sm:items-end">
          <legend className="sr-only">Details of the batch</legend>
          <Field label="Name" name="name" defaultValue={b.name} required maxLength={120} />
          <Field
            label="Start date"
            name="startDate"
            type="date"
            defaultValue={b.startDate}
            required
          />
          <Select label="Status" name="status" defaultValue={b.status}>
            <option value="planned">planned</option>
            <option value="running">running</option>
            <option value="closed">closed</option>
          </Select>
          {manage && (
            <Button type="submit" loading={save.isPending} className="sm:col-start-1">
              Save batch
            </Button>
          )}
        </fieldset>
      </form>
    </Card>
  );
}

/** Find a member of the college by name or e-mail address and pick them. */
function MemberSearch({
  label,
  action,
  pending,
  onPick,
}: {
  label: string;
  action: string;
  pending: boolean;
  onPick: (membershipId: string) => void;
}) {
  const [q, setQ] = useState('');
  const found = useQuery({
    queryKey: ['members', 'pick', q],
    queryFn: ({ signal }) => listMembers({ q, status: 'active' }, undefined, signal),
    enabled: q.length >= 2,
  });
  return (
    <div className="space-y-2">
      <Field
        label={label}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value.trimStart())}
        hint="Type at least two letters of a name or e-mail address"
      />
      {found.isError && <ErrorState error={found.error} onRetry={() => void found.refetch()} />}
      {q.length >= 2 && found.data && (
        <ul className="space-y-1">
          {found.data.items.slice(0, 10).map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="break-words">
                {m.displayName} · {m.email}
              </span>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => onPick(m.id)}
                aria-label={`${action} ${m.displayName}`}
              >
                {action}
              </Button>
            </li>
          ))}
          {found.data.items.length === 0 && (
            <li className="text-sm text-muted-foreground">Nobody active matches.</li>
          )}
        </ul>
      )}
    </div>
  );
}

/** The list of one kind of people with a Remove button each, and the confirmation that names the person. */
function People({
  rows,
  none,
  kind,
  line,
  manage,
  title,
  pending,
  leaving,
  setLeaving,
  remove,
  action,
}: {
  rows: (Person & { detail: string })[];
  none: string;
  kind: 'trainer' | 'learner';
  line?: string;
  manage: boolean;
  title: (name: string) => string;
  pending: boolean;
  leaving: Person | null;
  setLeaving: (p: Person | null) => void;
  remove: (membershipId: string) => void;
  /** a second thing that can be done with one person */
  action?: (p: Person) => ReactNode;
}) {
  return (
    <>
      <ul className="space-y-2" aria-label={line}>
        {rows.map((p) => (
          <li
            key={p.membershipId}
            className="flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <span className="break-words">
              {p.name}
              {p.detail ? ` · ${p.detail}` : ''}
            </span>
            <span className="flex flex-wrap gap-2">
              {action?.(p)}
              {manage && (
                <Button
                  variant="secondary"
                  onClick={() => setLeaving(p)}
                  aria-label={`Remove ${kind} ${p.name}`}
                >
                  Remove
                </Button>
              )}
            </span>
          </li>
        ))}
        {rows.length === 0 && <li className="text-sm text-muted-foreground">{none}</li>}
      </ul>
      <ConfirmDialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        onConfirm={() => leaving && remove(leaving.membershipId)}
        pending={pending}
        title={title(leaving?.name ?? '')}
        description={REMOVAL_SENTENCE}
        confirmLabel={`Remove ${kind}`}
      />
    </>
  );
}

function Trainers({ b, manage }: { b: TrainingBatchDto; manage: boolean }) {
  const list = useQuery({
    queryKey: keys.trainers(b.id),
    queryFn: ({ signal }) => trainers(b.id, signal),
  });
  const stale = [keys.trainers(b.id), keys.batch(b.id)];
  const [as, setAs] = useState<'instructor' | 'assistant'>('instructor');
  const [leaving, setLeaving] = useState<Person | null>(null);
  const add = useWrite((m: string) => addTrainer(b.id, m, as), 'Trainer added.', stale);
  const remove = useWrite(
    (m: string) => removeTrainer(b.id, m),
    'Trainer removed.',
    stale,
    () => setLeaving(null),
  );
  return (
    <Card title="Trainers">
      {list.isPending ? (
        <ListSkeleton rows={2} label="Loading trainers" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <People
          rows={list.data.items.map((t) => ({ ...t, detail: t.participation }))}
          none="No trainer yet."
          kind="trainer"
          line="Trainers of the batch"
          manage={manage}
          title={(name) => `Remove ${name} as a trainer?`}
          pending={remove.isPending}
          leaving={leaving}
          setLeaving={setLeaving}
          remove={(m) => remove.mutate(m)}
        />
      )}
      {manage && (
        <div className="mt-4 space-y-3">
          <Select
            label="Add as"
            value={as}
            onChange={(e) => setAs(e.target.value as 'instructor' | 'assistant')}
          >
            <option value="instructor">instructor</option>
            <option value="assistant">assistant</option>
          </Select>
          <MemberSearch
            label="Find a trainer"
            action="Add trainer"
            pending={add.isPending}
            onPick={(m) => add.mutate(m)}
          />
        </div>
      )}
    </Card>
  );
}

function Learners({ b, manage }: { b: TrainingBatchDto; manage: boolean }) {
  const list = useInfiniteQuery({
    queryKey: keys.learners(b.id),
    queryFn: ({ pageParam, signal }) => learners(b.id, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const stale = [keys.learners(b.id), keys.batch(b.id)];
  const [leaving, setLeaving] = useState<Person | null>(null);
  const [certifying, setCertifying] = useState<Person | null>(null);
  const { has } = usePermissions();
  const add = useWrite((m: string) => enrol(b.id, [m]), 'Learner added.', stale);
  const remove = useWrite(
    (m: string) => removeLearner(b.id, m),
    'Learner removed.',
    stale,
    () => setLeaving(null),
  );
  return (
    <Card title={`Learners (${b.learnerCount})`}>
      {list.isPending ? (
        <ListSkeleton rows={3} label="Loading learners" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <People
          rows={list.data.pages.flatMap((p) => p.items).map((l) => ({ ...l, detail: l.email }))}
          none="No learner yet."
          kind="learner"
          line="Learners of the batch"
          manage={manage}
          title={(name) => `Remove ${name} from ${b.name}?`}
          pending={remove.isPending}
          leaving={leaving}
          setLeaving={setLeaving}
          remove={(m) => remove.mutate(m)}
          action={
            has('certificate.approve')
              ? (p) => (
                  <Button
                    variant="secondary"
                    onClick={() => setCertifying(p)}
                    aria-label={`Issue a certificate to ${p.name}`}
                  >
                    Certificate
                  </Button>
                )
              : undefined
          }
        />
      )}
      {certifying && (
        <IssueCertificateDialog
          programId={b.programId}
          membershipId={certifying.membershipId}
          name={certifying.name}
          onClose={() => setCertifying(null)}
        />
      )}
      <LoadMore list={list} />
      {manage && (
        <div className="mt-4">
          <MemberSearch
            label="Find a learner"
            action="Add learner"
            pending={add.isPending}
            onPick={(m) => add.mutate(m)}
          />
        </div>
      )}
    </Card>
  );
}
