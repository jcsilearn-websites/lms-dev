import type { DataAnswerKey, SecurityManagedChallenge } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { Badge, Card } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { usePermissions } from '../auth/useMe';
import { listMembers } from '../members/members.api';
import { LabHeader } from './components/lab';
import { ManageNav } from './components/ManageNav';
import {
  getAnswerKey,
  installChallenge,
  managedList,
  patchChallenge,
  securityKeys,
} from './security.api';
import { securityMessage } from './words';

const textArea =
  'block min-h-24 w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm';

function AnswerKey({ challenge }: { challenge: SecurityManagedChallenge }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ id: string; displayName: string; email: string }[] | null>(
    null,
  );
  const [shown, setShown] = useState<DataAnswerKey | null>(null);
  const search = useMutation({
    mutationFn: () => listMembers({ q: q.trim() }, undefined),
    onSuccess: (r) => setFound(r.items.slice(0, 8)),
    onError: (e) => toast.error(securityMessage(e)),
  });
  const look = useMutation({
    mutationFn: (memberId: string) => getAnswerKey(challenge.id, memberId),
    onSuccess: setShown,
    onError: (e) => toast.error(securityMessage(e)),
  });
  return (
    <Card title="Check one learner's answers">
      <Alert tone="info">
        Looking up a learner's expected answers is written to the audit log with your name. Use it
        to check a disputed mark, not to browse.
      </Alert>
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim().length >= 2) search.mutate();
        }}
      >
        <div className="min-w-56 flex-1">
          <Field
            label="Find a learner by name or e-mail"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoComplete="off"
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          loading={search.isPending}
          disabled={q.trim().length < 2}
        >
          Search
        </Button>
      </form>
      {found && found.length === 0 && <p className="mt-2 text-sm">Nobody found.</p>}
      {found && found.length > 0 && (
        <ul className="mt-3 space-y-1">
          {found.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                {m.displayName} <span className="text-muted-foreground">{m.email}</span>
              </span>
              <Button
                variant="secondary"
                loading={look.isPending}
                onClick={() => look.mutate(m.id)}
              >
                Show expected answers
              </Button>
            </li>
          ))}
        </ul>
      )}
      {shown && (
        <div className="mt-4 space-y-2 text-sm">
          <p className="font-semibold">
            {shown.member.name} (definition v{shown.definitionVersion}, seed v{shown.seedVersion})
          </p>
          <table className="w-full text-left">
            <caption className="sr-only">Expected answers of {shown.member.name}</caption>
            <thead>
              <tr>
                <th scope="col" className="py-1 pr-3">
                  Question
                </th>
                <th scope="col" className="py-1 pr-3">
                  Expected
                </th>
                <th scope="col" className="py-1">
                  Given in the latest attempt
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.questions.map((x) => (
                <tr key={x.id}>
                  <td className="py-1 pr-3">{x.text}</td>
                  <td className="py-1 pr-3 font-mono">{x.expected}</td>
                  <td className="py-1 font-mono">
                    {shown.latestAttempt?.answers[x.id] ?? 'no answer'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Challenge({ c }: { c: SecurityManagedChallenge }) {
  const qc = useQueryClient();
  const id = useId();
  const [title, setTitle] = useState(c.title);
  const [brief, setBrief] = useState(c.brief);
  const [cap, setCap] = useState(c.attemptsCap);
  const save = useMutation({
    mutationFn: (body: Parameters<typeof patchChallenge>[1]) => patchChallenge(c.id, body),
    onSuccess: (d) => {
      qc.setQueryData(
        securityKeys.manageList,
        (
          old:
            | {
                items: SecurityManagedChallenge[];
                available: { key: string; kind: string; title: string }[];
              }
            | undefined,
        ) => (old ? { ...old, items: old.items.map((x) => (x.id === d.id ? d : x)) } : old),
      );
      void qc.invalidateQueries({ queryKey: securityKeys.list });
      toast.success('Saved.');
    },
    onError: (e) => toast.error(securityMessage(e)),
  });
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card title={c.title}>
        <p className="text-sm text-muted-foreground">
          <Badge tone={c.status === 'published' ? 'success' : 'neutral'}>
            <span className="capitalize">{c.status}</span>
          </Badge>{' '}
          {c.attempts} attempts so far. Every learner gets their own material; the questions are the
          same and so is the marking.
        </p>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ title: title.trim(), brief, attemptsCap: cap });
          }}
        >
          <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <div className="space-y-1">
            <label htmlFor={`${id}-b`} className="block text-sm font-semibold">
              Brief shown to learners
            </label>
            <textarea
              id={`${id}-b`}
              className={textArea}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
            />
          </div>
          <Field
            label="Attempts for each learner"
            type="number"
            min={1}
            max={50}
            value={cap}
            onChange={(e) => setCap(Number(e.target.value))}
            hint="Lowering this never removes attempts already made."
          />
          <Button type="submit" loading={save.isPending} disabled={!title.trim()}>
            Save changes
          </Button>
        </form>
        <div className="mt-4 flex flex-wrap gap-2">
          {c.status !== 'published' && (
            <Button loading={save.isPending} onClick={() => save.mutate({ status: 'published' })}>
              Publish
            </Button>
          )}
          {c.status === 'published' && (
            <Button variant="secondary" onClick={() => save.mutate({ status: 'draft' })}>
              Unpublish
            </Button>
          )}
          {c.status !== 'archived' && (
            <Button variant="secondary" onClick={() => save.mutate({ status: 'archived' })}>
              Archive
            </Button>
          )}
        </div>
      </Card>
      <AnswerKey challenge={c} />
    </div>
  );
}

/** Staff: set up, publish and tune the security challenges. */
export function SecurityManagePage() {
  const qc = useQueryClient();
  const perms = usePermissions();
  const q = useQuery({
    queryKey: securityKeys.manageList,
    queryFn: ({ signal }) => managedList(signal),
  });
  const install = useMutation({
    mutationFn: installChallenge,
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: securityKeys.manageList });
      toast.success(`"${d.title}" is set up as a draft.`);
    },
    onError: (e) => toast.error(securityMessage(e)),
  });
  if (!perms.has('ailab.manage')) return <EmptyState title="This page is for administrators" />;
  if (q.isPending) return <ListSkeleton rows={3} label="Loading the security challenges" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <div className="space-y-6">
      <LabHeader
        title="Manage security challenges"
        description="Cyber Security & Ethical Hacking: every learner gets their own logs, snippets and flags, made from a secret seed. Nothing is ever run."
      />
      <ManageNav />
      {q.data.available.length > 0 && (
        <Card title="Available to set up">
          <ul className="space-y-2">
            {q.data.available.map((a) => (
              <li key={a.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-semibold">{a.title}</span>
                <Button loading={install.isPending} onClick={() => install.mutate(a.key)}>
                  Set up as a draft
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {q.data.items.length === 0 ? (
        <EmptyState title="Nothing set up yet" description="Set up a challenge above." />
      ) : (
        q.data.items.map((c) => <Challenge key={c.id} c={c} />)
      )}
    </div>
  );
}
