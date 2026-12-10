import type { CorpusDetail } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { ConfirmDialog } from '../../shared/ui/dialog';
import { Field } from '../../shared/ui/field';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { usePermissions } from '../auth/useMe';
import {
  addDocument,
  addGold,
  ailabKeys,
  createCorpus,
  deleteDocument,
  deleteGold,
  getSettings,
  manageCorpora,
  manageCorpus,
  patchCorpus,
  patchGold,
  updateSettings,
  uploadDocument,
} from './ailab.api';
import { ailabMessage } from './words';

function Settings() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ailabKeys.settings,
    queryFn: ({ signal }) => getSettings(signal),
  });
  const [member, setMember] = useState<string | null>(null);
  const [college, setCollege] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: updateSettings,
    onSuccess: (s) => {
      qc.setQueryData(ailabKeys.settings, s);
      void qc.invalidateQueries({ queryKey: ailabKeys.status });
      setMember(null);
      setCollege(null);
      toast.success('Settings saved.');
    },
    onError: (e) => toast.error(ailabMessage(e)),
  });
  if (q.isPending) return <ListSkeleton rows={2} label="Loading the settings" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data;
  return (
    <Card title="College settings">
      <label className="flex min-h-11 items-center gap-3 font-medium">
        <input
          type="checkbox"
          className="h-6 w-6"
          checked={s.enabled}
          disabled={save.isPending}
          onChange={(e) => save.mutate({ enabled: e.target.checked })}
        />
        AI Skills Lab is switched on
      </label>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field
          label="AI calls per member per day"
          type="number"
          min={1}
          max={1000}
          value={member ?? String(s.dailyCallsPerMember)}
          onChange={(e) => setMember(e.target.value)}
        />
        <Field
          label="AI calls for the whole college per day"
          type="number"
          min={1}
          max={100000}
          value={college ?? String(s.dailyCallsPerTenant)}
          onChange={(e) => setCollege(e.target.value)}
        />
      </div>
      <Button
        className="mt-3"
        variant="secondary"
        loading={save.isPending}
        disabled={member === null && college === null}
        onClick={() =>
          save.mutate({
            ...(member !== null ? { dailyCallsPerMember: Number(member) } : {}),
            ...(college !== null ? { dailyCallsPerTenant: Number(college) } : {}),
          })
        }
      >
        Save limits
      </Button>
    </Card>
  );
}

function CorpusEditor({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ailabKeys.manage(id),
    queryFn: ({ signal }) => manageCorpus(id, signal),
  });
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [question, setQuestion] = useState('');
  const [snippet, setSnippet] = useState('');
  const [visible, setVisible] = useState(false);
  const [removing, setRemoving] = useState<{
    kind: 'doc' | 'gold';
    id: string;
    name: string;
  } | null>(null);
  const fileId = useId();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ailabKeys.manage(id) });
    void qc.invalidateQueries({ queryKey: ailabKeys.manageList });
    void qc.invalidateQueries({ queryKey: ailabKeys.corpora });
  };
  const fail = (e: unknown) => toast.error(ailabMessage(e));
  const addDoc = useMutation({
    mutationFn: () => addDocument(id, title.trim(), body),
    onSuccess: () => {
      setTitle('');
      setBody('');
      toast.success('Document added.');
      refresh();
    },
    onError: fail,
  });
  const up = useMutation({
    mutationFn: (f: File) => uploadDocument(id, f),
    onSuccess: () => {
      toast.success('File added.');
      refresh();
    },
    onError: fail,
  });
  const addG = useMutation({
    mutationFn: () =>
      addGold(id, { question: question.trim(), expectedSnippet: snippet.trim(), visible }),
    onSuccess: () => {
      setQuestion('');
      setSnippet('');
      toast.success('Test question added.');
      refresh();
    },
    onError: fail,
  });
  const toggle = useMutation({
    mutationFn: (v: { id: string; visible: boolean }) => patchGold(v.id, { visible: v.visible }),
    onSuccess: refresh,
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (r: { kind: 'doc' | 'gold'; id: string }) =>
      r.kind === 'doc' ? deleteDocument(r.id) : deleteGold(r.id),
    onSuccess: () => {
      setRemoving(null);
      toast.success('Removed.');
      refresh();
    },
    onError: fail,
  });
  if (q.isPending) return <ListSkeleton rows={5} label="Loading the collection" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d: CorpusDetail = q.data;
  return (
    <div className="space-y-6">
      <Card title={`Documents (${d.documents.length} of 100)`}>
        {d.documents.length === 0 ? (
          <EmptyState title="No documents" description="Paste text or upload a .txt or .md file." />
        ) : (
          <ul className="divide-y divide-border">
            {d.documents.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-sm font-medium">{x.title}</span>
                <Button
                  variant="secondary"
                  onClick={() => setRemoving({ kind: 'doc', id: x.id, name: x.title })}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            addDoc.mutate();
          }}
        >
          <Field
            label="Document title"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="space-y-1">
            <label htmlFor={`${fileId}-b`} className="block text-sm font-semibold">
              Text
            </label>
            <textarea
              id={`${fileId}-b`}
              className="block min-h-32 w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm"
              maxLength={50000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              loading={addDoc.isPending}
              disabled={!title.trim() || !body.trim()}
            >
              Add document
            </Button>
            <label htmlFor={fileId} className="text-sm font-semibold">
              Or upload .txt / .md{' '}
              <input
                id={fileId}
                type="file"
                accept=".txt,.md,text/plain,text/markdown"
                disabled={up.isPending}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) up.mutate(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </form>
      </Card>

      <Card title={`Test questions (${d.gold.length})`}>
        <p className="mb-3 text-sm text-muted-foreground">
          A question is found when its expected text appears in a retrieved piece. Learners see the
          wording of visible questions only; hidden ones count in the score.
        </p>
        {d.gold.length === 0 ? (
          <EmptyState
            title="No test questions"
            description="Add some so learners can evaluate their settings."
          />
        ) : (
          <ul className="divide-y divide-border">
            {d.gold.map((g) => (
              <li key={g.id} className="space-y-1 py-3">
                <p className="text-sm font-medium">{g.question}</p>
                <p className="text-sm text-muted-foreground">Expected: {g.expectedSnippet}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Badge tone={g.visible ? 'success' : 'neutral'}>
                    {g.visible ? 'Visible' : 'Hidden'}
                  </Badge>
                  <Button
                    variant="secondary"
                    onClick={() => toggle.mutate({ id: g.id, visible: !g.visible })}
                  >
                    {g.visible ? 'Hide from learners' : 'Show to learners'}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => setRemoving({ kind: 'gold', id: g.id, name: g.question })}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            addG.mutate();
          }}
        >
          <Field
            label="Question"
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <Field
            label="Expected text"
            hint="Words copied exactly from a document: the answer's passage."
            value={snippet}
            maxLength={500}
            onChange={(e) => setSnippet(e.target.value)}
          />
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              className="h-6 w-6"
              checked={visible}
              onChange={(e) => setVisible(e.target.checked)}
            />
            Show this question to learners
          </label>
          <Button
            type="submit"
            loading={addG.isPending}
            disabled={!question.trim() || !snippet.trim()}
          >
            Add test question
          </Button>
        </form>
      </Card>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing)}
        pending={remove.isPending}
        title={removing?.kind === 'doc' ? 'Remove this document?' : 'Remove this test question?'}
        description={
          <>
            "{removing?.name}" will be removed. Learners' earlier scores stop counting on the
            leaderboard.
          </>
        }
        confirmLabel="Remove"
      />
    </div>
  );
}

/** Staff: the college switch and limits, collections, documents, test questions. */
export function ManagePage() {
  const { has } = usePermissions();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ailabKeys.manageList,
    queryFn: ({ signal }) => manageCorpora(signal),
  });
  const [chosen, setChosen] = useState('');
  const [title, setTitle] = useState('');
  const create = useMutation({
    mutationFn: () => createCorpus(title.trim(), ''),
    onSuccess: (c) => {
      setTitle('');
      setChosen(c.id);
      void qc.invalidateQueries({ queryKey: ailabKeys.manageList });
      toast.success('Collection created.');
    },
    onError: (e) => toast.error(ailabMessage(e)),
  });
  const archive = useMutation({
    mutationFn: (v: { id: string; status: 'active' | 'archived' }) =>
      patchCorpus(v.id, { status: v.status }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ailabKeys.manageList });
      void qc.invalidateQueries({ queryKey: ailabKeys.corpora });
    },
    onError: (e) => toast.error(ailabMessage(e)),
  });
  if (!has('ailab.manage'))
    return (
      <div className="space-y-4">
        <PageHeader title="Manage the lab" />
        <Alert>You do not have permission to manage AI Skills Lab.</Alert>
      </div>
    );
  return (
    <div className="space-y-6">
      <PageHeader
        title="Manage the lab"
        description="Switch the lab on, set limits, and prepare document collections for the RAG Lab."
        actions={
          <>
            <Link
              to={'/ailab/manage/summary' as '/'}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline"
            >
              Lab summary
            </Link>
            <Link
              to={'/ailab/manage/prompt' as '/'}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline"
            >
              Prompt Arena challenges
            </Link>
            <Link
              to={'/ailab/manage/data' as '/'}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline"
            >
              Data challenges
            </Link>
            <Link
              to={'/ailab/manage/security' as '/'}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline"
            >
              Security challenges
            </Link>
          </>
        }
      />
      <Settings />
      <Card title="Document collections">
        {q.isPending && <ListSkeleton rows={3} label="Loading the collections" />}
        {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {q.data && q.data.items.length === 0 && (
          <EmptyState title="No collections" description="Create the first one below." />
        )}
        {q.data && q.data.items.length > 0 && (
          <ul className="divide-y divide-border">
            {q.data.items.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div>
                  <p className="text-sm font-medium">{c.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {c.documentCount} documents, {c.goldCount} test questions ({c.visibleGoldCount}{' '}
                    visible)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {c.status === 'archived' && <Badge>Archived</Badge>}
                  <Button
                    variant="secondary"
                    aria-pressed={chosen === c.id}
                    onClick={() => setChosen(chosen === c.id ? '' : c.id)}
                  >
                    {chosen === c.id ? 'Close' : 'Edit'}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      archive.mutate({
                        id: c.id,
                        status: c.status === 'active' ? 'archived' : 'active',
                      })
                    }
                  >
                    {c.status === 'active' ? 'Archive' : 'Restore'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) create.mutate();
          }}
        >
          <Field
            className="min-w-60 flex-1"
            label="New collection"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Button type="submit" loading={create.isPending} disabled={!title.trim()}>
            Create
          </Button>
        </form>
      </Card>
      {chosen && <CorpusEditor id={chosen} />}
    </div>
  );
}
