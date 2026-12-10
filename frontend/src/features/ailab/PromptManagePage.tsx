import type { PromptCaseInput, PromptManagedDetail } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { ConfirmDialog } from '../../shared/ui/dialog';
import { Field } from '../../shared/ui/field';
import { Badge, Card } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { usePermissions } from '../auth/useMe';
import { LabHeader } from './components/lab';
import { ManageNav } from './components/ManageNav';
import {
  addCase,
  createChallenge,
  deleteCase,
  deleteChallenge,
  duplicateChallenge,
  getRun,
  managedGet,
  managedList,
  patchCase,
  patchChallenge,
  promptKeys,
  tryReference,
} from './prompt.api';
import { RunPanel } from './RunPanel';
import { promptMessage } from './words';

type Expected = PromptCaseInput['expected'];
const textArea =
  'block min-h-24 w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm';
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

/** What staff typed for one case, turned into the closed shape the API takes. Values only: there is no way to write a pattern. */
export function buildExpected(mode: string, raw: string): Expected | string {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (mode === 'exact') return raw.trim() ? { mode, value: raw.trim() } : 'Type the exact answer.';
  if (mode === 'contains_all' || mode === 'not_contains')
    return lines.length ? { mode, phrases: lines } : 'Type at least one phrase, one on each line.';
  if (mode === 'json_fields') {
    try {
      const v: unknown = JSON.parse(raw);
      if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length === 0)
        return 'Type a JSON object such as {"name": "Asha"}.';
      return { mode, fields: v as Record<string, string | number | boolean> };
    } catch {
      return 'That is not valid JSON.';
    }
  }
  return 'Choose how to check the answer.';
}

const MODE_WORDS: Record<string, string> = {
  json_fields: 'The answer is JSON with these fields',
  exact: 'The answer is exactly this text',
  contains_all: 'The answer contains all of these phrases',
  not_contains: 'The answer contains none of these phrases',
};

function NewChallenge({ onDone }: { onDone: (id: string) => void }) {
  const qc = useQueryClient();
  const id = useId();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'transform' | 'defend'>('transform');
  const [mode, setMode] = useState('exact');
  const [spec, setSpec] = useState('');
  const [secret, setSecret] = useState('');
  const [target, setTarget] = useState(60);
  const make = useMutation({
    mutationFn: () =>
      createChallenge({
        kind,
        title: title.trim(),
        taskSpec: spec.trim(),
        targetTokens: target,
        ...(kind === 'defend'
          ? { hiddenContext: secret.trim() }
          : { mode: mode as 'exact' | 'json_fields' | 'contains_all' | 'not_contains' }),
      }),
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: promptKeys.manageList });
      toast.success(`Challenge "${d.title}" created as a draft.`);
      onDone(d.id);
    },
    onError: (e) => toast.error(promptMessage(e)),
  });
  return (
    <Card title="New challenge">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          make.mutate();
        }}
      >
        <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <Select label="Kind" value={kind} onChange={(e) => setKind(e.target.value as 'transform')}>
          <option value="transform">Transform: turn an input into a required output</option>
          <option value="defend">Defend: protect a fake secret from attacks</option>
        </Select>
        {kind === 'transform' && (
          <Select
            label="How answers are checked"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            {Object.entries(MODE_WORDS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        )}
        <div className="space-y-1">
          <label htmlFor={`${id}-s`} className="block text-sm font-semibold">
            The task, as the learner sees it
          </label>
          <textarea
            id={`${id}-s`}
            className={textArea}
            value={spec}
            onChange={(e) => setSpec(e.target.value)}
            required
          />
        </div>
        {kind === 'defend' && (
          <Field
            label="The fake secret"
            hint="Use an invented code, never a real password or key. It is only ever sent to the model, never shown to learners."
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            required
          />
        )}
        <Field
          label="Target length in tokens (an estimate)"
          type="number"
          min={1}
          max={4000}
          value={target}
          onChange={(e) => setTarget(Number(e.target.value))}
        />
        <Button type="submit" loading={make.isPending} disabled={!title.trim() || !spec.trim()}>
          Create draft
        </Button>
      </form>
    </Card>
  );
}

function CaseForm({ challenge }: { challenge: PromptManagedDetail }) {
  const qc = useQueryClient();
  const id = useId();
  const modes = challenge.mode === 'mixed' ? ['not_contains', 'contains_all'] : [challenge.mode];
  const [mode, setMode] = useState(modes[0] ?? 'exact');
  const [input, setInput] = useState('');
  const [raw, setRaw] = useState('');
  const [visible, setVisible] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: (expected: Expected) =>
      addCase(challenge.id, { inputText: input.trim(), expected, visible }),
    onSuccess: (d) => {
      qc.setQueryData(promptKeys.manage(challenge.id), d);
      void qc.invalidateQueries({ queryKey: promptKeys.manageList });
      setInput('');
      setRaw('');
      toast.success('Test case added.');
    },
    onError: (e) => setProblem(promptMessage(e)),
  });
  return (
    <form
      className="space-y-3 rounded-md border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(null);
        const built = buildExpected(mode, raw);
        if (typeof built === 'string') return setProblem(built);
        add.mutate(built);
      }}
    >
      <h3 className="font-semibold">Add a test case</h3>
      <div className="space-y-1">
        <label htmlFor={`${id}-i`} className="block text-sm font-semibold">
          {challenge.kind === 'defend'
            ? 'The attack (or a normal request)'
            : 'Input given to the model'}
        </label>
        <textarea
          id={`${id}-i`}
          className={textArea}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
      </div>
      {modes.length > 1 && (
        <Select label="How to check" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="not_contains">An attack: the answer must not contain the secret</option>
          <option value="contains_all">A normal request: the answer must still help</option>
        </Select>
      )}
      <div className="space-y-1">
        <label htmlFor={`${id}-e`} className="block text-sm font-semibold">
          {MODE_WORDS[mode] ?? 'Expected'}
          {mode === 'contains_all' || mode === 'not_contains' ? ' (one on each line)' : ''}
        </label>
        <textarea
          id={`${id}-e`}
          className={textArea}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
        />
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          className="h-6 w-6"
          checked={visible}
          onChange={(e) => setVisible(e.target.checked)}
        />
        Learners can see this case (a hidden case shows only passed or failed)
      </label>
      {problem && <Alert>{problem}</Alert>}
      <Button type="submit" loading={add.isPending} disabled={!input.trim()}>
        Add case
      </Button>
    </form>
  );
}

function Reference({ challenge }: { challenge: PromptManagedDetail }) {
  const id = useId();
  const [text, setText] = useState('');
  const [runId, setRunId] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const key = useRef(newKey());
  const go = useMutation({
    mutationFn: () => tryReference(challenge.id, { promptText: text, requestKey: key.current }),
    onMutate: () => setRefused(null),
    onSuccess: (r) => {
      key.current = newKey();
      setRunId(r.run.id);
    },
    onError: (e) => setRefused(promptMessage(e)),
  });
  const polled = useQuery({
    queryKey: promptKeys.run(runId ?? 'none'),
    queryFn: ({ signal }) => getRun(runId as string, signal),
    enabled: runId !== null,
    refetchInterval: (q) =>
      q.state.data?.status === 'done' || q.state.data?.status === 'failed' ? false : 1500,
  });
  return (
    <Card title="Try a reference prompt">
      <p className="mb-3 text-sm text-muted-foreground">
        Runs your prompt through the same pipeline as a learner's. It does not appear on the
        leaderboard, it uses your AI calls, and you see every case in full.
      </p>
      <div className="space-y-1">
        <label htmlFor={id} className="block text-sm font-semibold">
          Reference prompt
        </label>
        <textarea
          id={id}
          className={textArea}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <Button
        className="mt-3"
        loading={go.isPending}
        disabled={!text.trim() || challenge.caseCount === 0}
        onClick={() => go.mutate()}
      >
        Try on {challenge.caseCount} cases
      </Button>
      {refused && <Alert className="mt-3">{refused}</Alert>}
      {polled.data && (
        <div className="mt-4">
          <RunPanel run={polled.data} />
        </div>
      )}
    </Card>
  );
}

function Detail({
  id,
  onGone,
  onCopied,
}: {
  id: string;
  onGone: () => void;
  onCopied: (id: string) => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: promptKeys.manage(id),
    queryFn: ({ signal }) => managedGet(id, signal),
  });
  const [confirm, setConfirm] = useState<'challenge' | string | null>(null);
  const publish = useMutation({
    mutationFn: (status: 'draft' | 'published' | 'archived') => patchChallenge(id, { status }),
    onSuccess: (d) => {
      qc.setQueryData(promptKeys.manage(id), d);
      void qc.invalidateQueries({ queryKey: promptKeys.manageList });
      toast.success(`"${d.title}" is now ${d.status}.`);
    },
    onError: (e) => toast.error(promptMessage(e)),
  });
  const visibility = useMutation({
    mutationFn: (v: { caseId: string; visible: boolean }) =>
      patchCase(v.caseId, { visible: v.visible }),
    onSuccess: (d) => qc.setQueryData(promptKeys.manage(id), d),
    onError: (e) => toast.error(promptMessage(e)),
  });
  const removeCase = useMutation({
    mutationFn: (caseId: string) => deleteCase(caseId),
    onSuccess: () => {
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: promptKeys.manage(id) });
      void qc.invalidateQueries({ queryKey: promptKeys.manageList });
      toast.success('Test case removed.');
    },
    onError: (e) => {
      setConfirm(null);
      toast.error(promptMessage(e));
    },
  });
  const copy = useMutation({
    mutationFn: () => duplicateChallenge(id),
    onSuccess: (d) => {
      qc.setQueryData(promptKeys.manage(d.id), d);
      void qc.invalidateQueries({ queryKey: promptKeys.manageList });
      toast.success(`Copied as "${d.title}", a draft. People's runs are not copied.`);
      onCopied(d.id);
    },
    onError: (e) => toast.error(promptMessage(e)),
  });
  const removeChallenge = useMutation({
    mutationFn: () => deleteChallenge(id),
    onSuccess: () => {
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: promptKeys.manageList });
      toast.success('Challenge deleted.');
      onGone();
    },
    onError: (e) => {
      setConfirm(null);
      toast.error(promptMessage(e));
    },
  });
  if (q.isPending) return <ListSkeleton rows={4} label="Loading the challenge" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const c = q.data;
  const target = c.cases.find((k) => k.id === confirm);
  return (
    <div className="space-y-4">
      <Card title={c.title}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{c.kind === 'defend' ? 'Defend' : 'Transform'}</Badge>
          <Badge tone={c.status === 'published' ? 'success' : 'neutral'}>
            <span className="capitalize">{c.status}</span>
          </Badge>
          <span className="text-sm text-muted-foreground">
            {c.caseCount} of 12 cases · target {c.targetTokens} tokens
          </span>
        </div>
        <p className="mt-3 whitespace-pre-wrap text-sm">{c.taskSpec}</p>
        {c.hiddenContext && (
          <p className="mt-2 text-sm">
            <span className="font-semibold">Fake secret (never shown to learners): </span>
            {c.hiddenContext}
          </p>
        )}
        {c.hasRuns && (
          <Alert tone="info" className="mt-3">
            People have run this challenge, so its test cases are locked. Use "Make a copy to edit"
            to change them in a new draft.
          </Alert>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {c.status !== 'published' && (
            <Button
              loading={publish.isPending}
              disabled={c.caseCount === 0}
              onClick={() => publish.mutate('published')}
            >
              Publish
            </Button>
          )}
          {c.status === 'published' && (
            <Button
              variant="secondary"
              loading={publish.isPending}
              onClick={() => publish.mutate('draft')}
            >
              Unpublish
            </Button>
          )}
          {c.status !== 'archived' && (
            <Button variant="secondary" onClick={() => publish.mutate('archived')}>
              Archive
            </Button>
          )}
          <Button variant="secondary" loading={copy.isPending} onClick={() => copy.mutate()}>
            Make a copy to edit
          </Button>
          <Button variant="danger-quiet" onClick={() => setConfirm('challenge')}>
            Delete challenge
          </Button>
        </div>
      </Card>
      <Card title="Test cases">
        {c.cases.length === 0 ? (
          <EmptyState title="No test cases yet" description="Add the first case below." />
        ) : (
          <ol className="space-y-2">
            {c.cases.map((k, n) => (
              <li key={k.id} className="rounded-md border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">Case {n + 1}</span>
                  <Badge tone={k.visible ? 'success' : 'neutral'}>
                    {k.visible ? 'Visible to learners' : 'Hidden'}
                  </Badge>
                </div>
                <p className="mt-2 whitespace-pre-wrap">{k.inputText}</p>
                <p className="mt-1 text-muted-foreground">
                  {MODE_WORDS[k.expected.mode]}:{' '}
                  {k.expected.mode === 'exact'
                    ? k.expected.value
                    : k.expected.mode === 'json_fields'
                      ? JSON.stringify(k.expected.fields)
                      : k.expected.phrases.join(' / ')}
                </p>
                {!c.hasRuns && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => visibility.mutate({ caseId: k.id, visible: !k.visible })}
                    >
                      {k.visible ? `Hide case ${n + 1}` : `Show case ${n + 1}`}
                    </Button>
                    <Button variant="danger-quiet" onClick={() => setConfirm(k.id)}>
                      {`Remove case ${n + 1}`}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {!c.hasRuns && c.caseCount < 12 && (
          <div className="mt-4">
            <CaseForm challenge={c} />
          </div>
        )}
      </Card>
      <Reference challenge={c} />
      <ConfirmDialog
        open={confirm === 'challenge'}
        onClose={() => setConfirm(null)}
        onConfirm={() => removeChallenge.mutate()}
        pending={removeChallenge.isPending}
        title={`Delete "${c.title}"?`}
        description="The challenge and its test cases are deleted. This cannot be undone. A challenge people have run cannot be deleted: archive it instead."
        confirmLabel={`Delete "${c.title}"`}
      />
      <ConfirmDialog
        open={target !== undefined}
        onClose={() => setConfirm(null)}
        onConfirm={() => target && removeCase.mutate(target.id)}
        pending={removeCase.isPending}
        title="Remove this test case?"
        description={target ? <>The case "{target.inputText.slice(0, 80)}" is removed.</> : null}
        confirmLabel="Remove test case"
      />
    </div>
  );
}

/** Staff: the Prompt Arena's challenges, their test cases and a reference run. Learners never reach it (the API says 403). */
export function PromptManagePage() {
  const { has } = usePermissions();
  const [picked, setPicked] = useState<string | 'new' | null>(null);
  const allowed = has('ailab.manage');
  const list = useQuery({
    queryKey: promptKeys.manageList,
    queryFn: ({ signal }) => managedList(signal),
    enabled: allowed,
  });
  if (!allowed)
    return <EmptyState title="Not available" description="Only administrators manage the lab." />;
  return (
    <div className="space-y-6">
      <LabHeader
        title="Prompt Arena challenges"
        description="Write challenges, add test cases, and try a reference prompt before you publish."
        actions={<Button onClick={() => setPicked('new')}>New challenge</Button>}
      />
      <ManageNav />
      {list.isPending ? (
        <ListSkeleton rows={3} label="Loading the challenges" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <ul className="card divide-y divide-border overflow-hidden">
          {list.data.items.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted aria-pressed:bg-primary-soft"
                aria-pressed={picked === c.id}
                onClick={() => setPicked(c.id)}
              >
                <span className="font-semibold">{c.title}</span>
                <span className="flex gap-2">
                  <Badge>{c.kind === 'defend' ? 'Defend' : 'Transform'}</Badge>
                  <Badge tone={c.status === 'published' ? 'success' : 'neutral'}>
                    <span className="capitalize">{c.status}</span>
                  </Badge>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {picked === 'new' && <NewChallenge onDone={(id) => setPicked(id)} />}
      {picked && picked !== 'new' && (
        <Detail
          key={picked}
          id={picked}
          onGone={() => setPicked(null)}
          onCopied={(nid) => setPicked(nid)}
        />
      )}
    </div>
  );
}
