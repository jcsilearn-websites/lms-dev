import type { ProgramDetail } from '@lms/backend/contracts';
import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { usePermissions } from '../auth/useMe';
import { courseKeys, getOutline, listOfferings } from '../courses/courses.api';
import { Check, field, LoadMore, useWrite } from './parts';
import {
  addStage,
  batches,
  createBatch,
  keys,
  patchProgram,
  program,
  renameStage,
  setProgramSkills,
  setStageOfferings,
  skills,
} from './training.api';

export function ProgramPage() {
  const id = useRouterState({ select: (s) => s.location.pathname }).split('/')[3] ?? '';
  const q = useQuery({ queryKey: keys.program(id), queryFn: ({ signal }) => program(id, signal) });
  const { has } = usePermissions();
  if (q.isPending) return <ListSkeleton rows={6} label="Loading the program" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  const manage = has('training.manage');
  return (
    <div className="space-y-4">
      <PageHeader title={p.title} description={`${p.code} · ${p.status}`} />
      <Details key={`details-${p.updatedAt}`} p={p} manage={manage} />
      <Stages p={p} manage={manage} />
      <Rules key={`rules-${p.updatedAt}`} p={p} manage={manage} />
      <ProgramSkills key={`skills-${p.skills.length}`} p={p} manage={manage} />
      <Batches programId={p.id} manage={manage} />
    </div>
  );
}

function Details({ p, manage }: { p: ProgramDetail; manage: boolean }) {
  const [approval, setApproval] = useState(p.requirePlatformApproval);
  const [scores, setScores] = useState(p.showScoresInVerification);
  const save = useWrite(
    (body: Record<string, unknown>) => patchProgram(p.id, body),
    'Program saved.',
    [keys.program(p.id), keys.programs],
  );
  return (
    <Card title="Details">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          save.mutate({
            title: field(f, 'title'),
            description: field(f, 'description'),
            durationWeeks: Number(field(f, 'weeks')),
            status: field(f, 'status'),
            requirePlatformApproval: approval,
            showScoresInVerification: scores,
          });
        }}
      >
        <fieldset disabled={!manage} className="space-y-3">
          <legend className="sr-only">Details of the program</legend>
          <Field label="Title" name="title" defaultValue={p.title} required maxLength={200} />
          <label className="block space-y-1 text-sm font-semibold">
            Description
            <textarea
              name="description"
              rows={3}
              maxLength={5000}
              defaultValue={p.description}
              className="block w-full rounded-md border border-input bg-surface p-2 text-base font-normal sm:text-sm"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Length in weeks"
              name="weeks"
              type="number"
              min={1}
              max={520}
              defaultValue={p.durationWeeks}
              required
            />
            <Select label="Status" name="status" defaultValue={p.status}>
              <option value="draft">draft</option>
              <option value="active">active</option>
              <option value="archived">archived</option>
            </Select>
          </div>
          <Check
            label="A certificate also needs the platform's approval"
            checked={approval}
            onChange={setApproval}
          />
          <Check
            label="The public certificate check shows the score"
            checked={scores}
            onChange={setScores}
          />
          {manage && (
            <Button type="submit" loading={save.isPending}>
              Save details
            </Button>
          )}
        </fieldset>
      </form>
    </Card>
  );
}

function Stages({ p, manage }: { p: ProgramDetail; manage: boolean }) {
  const add = useWrite((title: string) => addStage(p.id, title), 'Stage added.', [
    keys.program(p.id),
    keys.programs,
  ]);
  return (
    <Card title="Stages and their courses">
      <ol className="space-y-4">
        {p.stages.map((s, n) => (
          <li key={`${s.id}-${s.title}-${s.offerings.length}`}>
            <Stage programId={p.id} stage={s} number={n + 1} manage={manage} />
          </li>
        ))}
      </ol>
      {p.stages.length === 0 && (
        <p className="text-sm text-muted-foreground">No stage yet. A program needs at least one.</p>
      )}
      {manage && (
        <form
          className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            add.mutate(field(form, 'stage'), { onSuccess: () => form.reset() });
          }}
        >
          <Field label="New stage" name="stage" required maxLength={200} />
          <Button type="submit" variant="secondary" loading={add.isPending}>
            Add stage
          </Button>
        </form>
      )}
    </Card>
  );
}

function Stage({
  programId,
  stage,
  number,
  manage,
}: {
  programId: string;
  stage: ProgramDetail['stages'][number];
  number: number;
  manage: boolean;
}) {
  const stale = [keys.program(programId)];
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState(() => stage.offerings.map((o) => o.offeringId));
  const rename = useWrite(
    (title: string) => renameStage(programId, stage.id, title),
    'Stage renamed.',
    stale,
  );
  const save = useWrite(
    () => setStageOfferings(programId, stage.id, chosen),
    'Courses of the stage saved. Learners and trainers of its batches take part in them.',
    stale,
    () => setChoosing(false),
  );
  const offerings = useInfiniteQuery({
    queryKey: courseKeys.offeringList({}),
    queryFn: ({ pageParam, signal }) => listOfferings({}, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: choosing,
  });
  return (
    <section aria-label={`Stage ${number}`} className="rounded-md border border-border p-3">
      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          rename.mutate(field(e.currentTarget, 'title'));
        }}
      >
        <Field
          label={`Stage ${number} title`}
          name="title"
          defaultValue={stage.title}
          disabled={!manage}
          required
          maxLength={200}
        />
        {manage && (
          <Button type="submit" variant="secondary" loading={rename.isPending}>
            Rename
          </Button>
        )}
      </form>
      <ul className="mt-2 space-y-1 text-sm">
        {stage.offerings.map((o) => (
          <li key={o.offeringId} className="flex flex-wrap items-center gap-x-3">
            <span className="break-words">
              {o.courseCode} · {o.title}
            </span>
            <Link
              to={`/training/unlock/${o.offeringId}` as '/'}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline sm:min-h-9"
              aria-label={`Unlock rules of ${o.title}`}
            >
              Unlock rules
            </Link>
          </li>
        ))}
        {stage.offerings.length === 0 && <li className="text-muted-foreground">No course yet.</li>}
      </ul>
      {manage && !choosing && (
        <Button variant="secondary" className="mt-2" onClick={() => setChoosing(true)}>
          Choose courses
        </Button>
      )}
      {choosing && (
        <fieldset className="mt-3 space-y-1">
          <legend className="text-sm font-semibold">Classes in this stage</legend>
          {offerings.isPending && <ListSkeleton rows={2} label="Loading classes" />}
          {offerings.isError && (
            <ErrorState error={offerings.error} onRetry={() => void offerings.refetch()} />
          )}
          {offerings.data?.pages
            .flatMap((x) => x.items)
            .map((o) => (
              <Check
                key={o.id}
                label={`${o.courseCode} · ${o.courseTitle} (${o.termName}, ${o.status})`}
                checked={chosen.includes(o.id)}
                onChange={(on) =>
                  setChosen((c) => (on ? [...c, o.id] : c.filter((x) => x !== o.id)))
                }
              />
            ))}
          <LoadMore list={offerings} />
          <div className="flex gap-2">
            <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
              Save courses
            </Button>
            <Button variant="secondary" onClick={() => setChoosing(false)}>
              Cancel
            </Button>
          </div>
        </fieldset>
      )}
    </section>
  );
}

function Rules({ p, manage }: { p: ProgramDetail; manage: boolean }) {
  const offeringIds = [...new Set(p.stages.flatMap((s) => s.offerings.map((o) => o.offeringId)))];
  const outlines = useQueries({
    queries: offeringIds.map((id) => ({
      queryKey: courseKeys.outline(id),
      queryFn: ({ signal }: { signal: AbortSignal }) => getOutline(id, signal),
    })),
  });
  const items = outlines.flatMap((o) => o.data?.modules.flatMap((m) => m.items) ?? []);
  const rules = p.completionRules;
  const [final, setFinal] = useState(p.finalItemId ?? '');
  const [mandatory, setMandatory] = useState<string[]>(rules.mandatoryItemIds ?? []);
  const save = useWrite(
    (body: Record<string, unknown>) => patchProgram(p.id, body),
    'Completion rules saved.',
    [keys.program(p.id)],
  );
  return (
    <Card title="Completion rules">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const learning = field(e.currentTarget, 'learning');
          const finalPercent = field(e.currentTarget, 'finalPercent');
          const { minLearningPercent: _l, minFinalPercent: _f, ...others } = rules;
          save.mutate({
            finalItemId: final || null,
            completionRules: {
              ...others,
              ...(learning ? { minLearningPercent: Number(learning) } : {}),
              ...(finalPercent ? { minFinalPercent: Number(finalPercent) } : {}),
              mandatoryItemIds: mandatory,
            },
          });
        }}
      >
        <fieldset disabled={!manage} className="space-y-3">
          <legend className="sr-only">What a learner must do to complete the program</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Lessons completed, at least (%)"
              name="learning"
              type="number"
              min={0}
              max={100}
              step="0.01"
              defaultValue={rules.minLearningPercent}
              hint="Empty: no rule"
            />
            <Field
              label="Final assessment score, at least (%)"
              name="finalPercent"
              type="number"
              min={0}
              max={100}
              step="0.01"
              defaultValue={rules.minFinalPercent}
              hint="Empty: no rule"
            />
          </div>
          <Select label="Final assessment" value={final} onChange={(e) => setFinal(e.target.value)}>
            <option value="">None</option>
            {items
              .filter((i) => i.kind === 'assessment')
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                </option>
              ))}
          </Select>
          <details>
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">
              Items every learner must finish ({mandatory.length})
            </summary>
            {items.map((i) => (
              <Check
                key={i.id}
                label={i.title}
                checked={mandatory.includes(i.id)}
                onChange={(on) =>
                  setMandatory((c) => (on ? [...c, i.id] : c.filter((x) => x !== i.id)))
                }
              />
            ))}
          </details>
          {manage && (
            <Button type="submit" loading={save.isPending}>
              Save rules
            </Button>
          )}
        </fieldset>
      </form>
    </Card>
  );
}

function ProgramSkills({ p, manage }: { p: ProgramDetail; manage: boolean }) {
  const all = useQuery({
    queryKey: keys.skills,
    queryFn: ({ signal }) => skills(undefined, signal),
  });
  const [chosen, setChosen] = useState<Record<string, string>>(() =>
    Object.fromEntries(p.skills.map((s) => [s.skillId, s.minPercent?.toString() ?? ''])),
  );
  const save = useWrite(
    () =>
      setProgramSkills(
        p.id,
        Object.entries(chosen).map(([skillId, target]) => ({
          skillId,
          // a skill already in the program keeps its levels
          levels: p.skills.find((s) => s.skillId === skillId)?.levels ?? [
            { name: 'Beginner', minPercent: 0 },
          ],
          minPercent: target === '' ? null : Number(target),
        })),
      ),
    'Skills of the program saved.',
    [keys.program(p.id)],
  );
  return (
    <Card title="Skills measured">
      {all.isPending ? (
        <ListSkeleton rows={3} label="Loading skills" />
      ) : all.isError ? (
        <ErrorState error={all.error} onRetry={() => void all.refetch()} />
      ) : (
        <fieldset disabled={!manage} className="space-y-2">
          <legend className="sr-only">Skills measured by this program</legend>
          {all.data.items
            .filter((s) => !s.archived || s.id in chosen)
            .map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                <Check
                  label={s.name}
                  checked={s.id in chosen}
                  onChange={(on) =>
                    setChosen((c) => {
                      const next = { ...c };
                      if (on) next[s.id] = '';
                      else delete next[s.id];
                      return next;
                    })
                  }
                />
                {s.id in chosen && (
                  <label className="flex items-center gap-2 text-sm">
                    Target %
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      aria-label={`Target for ${s.name}`}
                      value={chosen[s.id]}
                      onChange={(e) => setChosen((c) => ({ ...c, [s.id]: e.target.value }))}
                      className="min-h-11 w-24 rounded-md border border-input bg-surface px-2 sm:min-h-9"
                    />
                  </label>
                )}
              </div>
            ))}
          {all.data.items.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Your college has no skill yet: add some on the Skills page.
            </p>
          )}
          {manage && (
            <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
              Save skills
            </Button>
          )}
        </fieldset>
      )}
    </Card>
  );
}

function Batches({ programId, manage }: { programId: string; manage: boolean }) {
  const list = useInfiniteQuery({
    queryKey: keys.batches(programId),
    queryFn: ({ pageParam, signal }) => batches(programId, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const create = useWrite(
    async (body: { name: string; startDate: string }) => {
      await createBatch(programId, { ...body, requestKey });
      setRequestKey(crypto.randomUUID());
    },
    'Batch created.',
    [keys.batches(programId), keys.programs],
  );
  return (
    <Card title="Batches">
      {list.isPending ? (
        <ListSkeleton rows={2} label="Loading batches" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <ul className="space-y-2">
          {list.data.pages
            .flatMap((x) => x.items)
            .map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  to={`/training/batches/${b.id}` as '/'}
                  className="inline-flex min-h-11 items-center font-semibold text-primary underline sm:min-h-9"
                >
                  {b.name}
                </Link>
                <span className="text-sm text-muted-foreground">
                  {b.learnerCount} learners · {b.trainerCount} trainers · starts {b.startDate}
                </span>
                <Badge>{b.status}</Badge>
              </li>
            ))}
          {list.data.pages[0]?.items.length === 0 && (
            <li className="text-sm text-muted-foreground">No batch yet.</li>
          )}
        </ul>
      )}
      <LoadMore list={list} />
      {manage && (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            create.mutate(
              { name: field(form, 'name'), startDate: field(form, 'startDate') },
              { onSuccess: () => form.reset() },
            );
          }}
        >
          <Field label="New batch" name="name" required maxLength={120} />
          <Field label="Start date" name="startDate" type="date" required />
          <Button type="submit" variant="secondary" loading={create.isPending}>
            Add batch
          </Button>
        </form>
      )}
    </Card>
  );
}
