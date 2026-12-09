import type { DataAttempt, DataChallengeDetail, DataHint } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { useId, useRef, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { ailabKeys, getStatus } from './ailab.api';
import {
  dataKeys,
  downloadDataFile,
  downloadDataZip,
  getAttempts,
  getBoard,
  getChallenge,
  submitAttempt,
} from './data.api';
import { dataMessage } from './words';

const TABS = [
  { id: 'work', label: 'Your answers' },
  { id: 'attempts', label: 'My attempts' },
  { id: 'board', label: 'Leaderboard' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** one key per intended attempt: a repeated click or a retry after a lost answer re-sends the SAME key and so records ONE attempt */
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

const when = (iso: string) => new Date(iso).toLocaleString();

function Downloads({ c }: { c: DataChallengeDetail }) {
  const [busy, setBusy] = useState<string | null>(null);
  const get = async (name: string, run: () => Promise<void>) => {
    setBusy(name);
    try {
      await run();
    } catch (e) {
      toast.error(dataMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title="Your data">
      <p className="text-sm text-muted-foreground">
        These files were made for you: another learner has different numbers. Load them in Power BI
        Desktop (Get data, Text/CSV). They contain a few deliberate data-quality problems to find
        and fix, as real data would.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          loading={busy === 'zip'}
          onClick={() => void get('zip', () => downloadDataZip(c.id, `${c.key}-data.zip`))}
        >
          Download all three files (ZIP)
        </Button>
        {c.files.map((f) => (
          <Button
            key={f.name}
            variant="secondary"
            loading={busy === f.name}
            onClick={() => void get(f.name, () => downloadDataFile(c.id, f.name))}
          >
            {f.name}
          </Button>
        ))}
      </div>
    </Card>
  );
}

function Hints({ hints }: { hints: DataHint[] }) {
  return (
    <Card title="Reference DAX">
      <p className="text-sm text-muted-foreground">
        You got every answer right, so here is one way to write each one in DAX.
      </p>
      <ul className="mt-3 space-y-3">
        {hints.map((h) => (
          <li key={h.questionId} className="text-sm">
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-muted p-3 font-mono text-xs">
              {h.text}
            </pre>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Chips({ attempt, c }: { attempt: DataAttempt; c: DataChallengeDetail }) {
  const text = new Map(c.questions.map((q, n) => [q.id, `Question ${n + 1}`]));
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Result of each question">
      {attempt.results.map((r) => (
        <li key={r.id}>
          <Badge tone={r.correct ? 'success' : 'danger'}>
            {text.get(r.id) ?? r.id}: {r.correct ? 'correct' : 'not correct'}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

function Work({ c }: { c: DataChallengeDetail }) {
  const qc = useQueryClient();
  const base = useId();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [last, setLast] = useState<DataAttempt | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef(newKey());
  const left = c.attemptsLeft;
  const filled = Object.values(answers).some((v) => v.trim() !== '');
  const send = useMutation({
    mutationFn: () => {
      const body = Object.fromEntries(
        Object.entries(answers)
          .map(([k, v]) => [k, v.trim()] as const)
          .filter(([, v]) => v !== ''),
      );
      return submitAttempt(c.id, { answers: body, requestKey: key.current });
    },
    onSuccess: (r) => {
      key.current = newKey();
      setProblem(null);
      setLast(r.attempt);
      qc.setQueryData<DataChallengeDetail>(dataKeys.challenge(c.id), (old) =>
        old
          ? {
              ...old,
              attemptsLeft: r.attemptsLeft,
              bestScore: Math.max(old.bestScore ?? 0, r.attempt.score),
              hints: r.hints ?? old.hints,
            }
          : old,
      );
      void qc.invalidateQueries({ queryKey: dataKeys.attempts(c.id) });
      void qc.invalidateQueries({ queryKey: dataKeys.board(c.id) });
      void qc.invalidateQueries({ queryKey: dataKeys.list });
      toast.success(
        r.attempt.perfect
          ? 'All correct. Well done!'
          : `${r.attempt.correct} of ${r.attempt.total} correct.`,
      );
    },
    onError: (e) => setProblem(dataMessage(e)),
  });
  return (
    <div className="space-y-4">
      <Downloads c={c} />
      <Card title="Your answers">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setProblem(null);
            send.mutate();
          }}
        >
          {c.questions.map((q, n) => (
            <div key={q.id} className="space-y-1">
              <label htmlFor={`${base}-${q.id}`} className="block text-sm font-semibold">
                {n + 1}. {q.text}
              </label>
              <input
                id={`${base}-${q.id}`}
                className="block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:min-h-10 sm:text-sm"
                inputMode={q.kind === 'number' ? 'decimal' : 'text'}
                autoComplete="off"
                maxLength={200}
                value={answers[q.id] ?? ''}
                onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
              />
            </div>
          ))}
          <p className="text-sm text-muted-foreground">
            Numbers may include commas, a currency sign or a % sign. You can answer only some of the
            questions.
          </p>
          {problem && <Alert tone="danger">{problem}</Alert>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={send.isPending} disabled={!filled || left < 1}>
              Submit answers
            </Button>
            <span className="text-sm" aria-live="polite">
              {left < 1 ? 'No attempts left' : `${left} of ${c.attemptsCap} attempts left`}
            </span>
          </div>
        </form>
        {last && (
          <div className="mt-4 space-y-2" aria-live="polite">
            <p className="font-semibold">
              Score {last.score} out of 100: {last.correct} of {last.total} correct
            </p>
            <Chips attempt={last} c={c} />
          </div>
        )}
      </Card>
      {c.hints && <Hints hints={c.hints} />}
    </div>
  );
}

function Attempts({ c }: { c: DataChallengeDetail }) {
  const q = useQuery({
    queryKey: dataKeys.attempts(c.id),
    queryFn: ({ signal }) => getAttempts(c.id, signal),
  });
  if (q.isPending) return <ListSkeleton rows={3} label="Loading your attempts" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.items.length === 0)
    return (
      <EmptyState
        title="No attempts yet"
        description="Submit your answers and each attempt will be listed here."
      />
    );
  return (
    <ol className="space-y-3">
      {q.data.items.map((a, n) => (
        <li key={a.id}>
          <Card>
            <p className="font-semibold">
              Attempt {q.data.items.length - n}: score {a.score}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {when(a.createdAt)}
              </span>
            </p>
            <div className="mt-2">
              <Chips attempt={a} c={c} />
            </div>
          </Card>
        </li>
      ))}
    </ol>
  );
}

function Board({ id }: { id: string }) {
  const q = useQuery({
    queryKey: dataKeys.board(id),
    queryFn: ({ signal }) => getBoard(id, signal),
  });
  if (q.isPending) return <ListSkeleton rows={4} label="Loading the leaderboard" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.items.length === 0)
    return (
      <EmptyState
        title="Nobody is on the leaderboard yet"
        description="The best score of each learner is listed here, fewer attempts first."
      />
    );
  return (
    <Card>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Leaderboard: best score, fewest attempts</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 pr-3">
              Rank
            </th>
            <th scope="col" className="py-2 pr-3">
              Learner
            </th>
            <th scope="col" className="py-2 pr-3">
              Best score
            </th>
            <th scope="col" className="py-2">
              Attempts
            </th>
          </tr>
        </thead>
        <tbody>
          {q.data.items.map((r) => (
            <tr key={r.rank} className={r.me ? 'font-semibold' : undefined}>
              <td className="py-2 pr-3 tabular-nums">{r.rank}</td>
              <td className="py-2 pr-3">
                {r.name}
                {r.me ? ' (you)' : ''}
              </td>
              <td className="py-2 pr-3 tabular-nums">{r.score}</td>
              <td className="py-2 tabular-nums">{r.attempts}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {q.data.mine && q.data.mine.rank > q.data.items.length && (
        <p className="mt-3 text-sm">
          You are number {q.data.mine.rank} of {q.data.total}, with a best score of{' '}
          {q.data.mine.score}.
        </p>
      )}
    </Card>
  );
}

/** One data challenge: your files, six answers, attempts and the board. */
export function DataChallengePage() {
  const id = useRouterState({ select: (s) => s.location.pathname.split('/')[3] ?? '' });
  const [tab, setTab] = useState<Tab>('work');
  const status = useQuery({
    queryKey: ailabKeys.status,
    queryFn: ({ signal }) => getStatus(signal),
  });
  const ch = useQuery({
    queryKey: dataKeys.challenge(id),
    queryFn: ({ signal }) => getChallenge(id, signal),
    enabled: status.data?.enabled === true,
  });
  if (!status.data || (status.data.enabled && ch.isPending))
    return <ListSkeleton rows={5} label="Loading the challenge" />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  if (!status.data.enabled)
    return (
      <Alert tone="info">
        AI Skills Lab is not switched on for your college yet. Ask an administrator.
      </Alert>
    );
  if (ch.isError) return <ErrorState error={ch.error} onRetry={() => void ch.refetch()} />;
  const c = ch.data;
  if (!c) return null;
  return (
    <div className="space-y-4">
      <PageHeader
        title={c.title}
        description="Power BI & Data Analytics"
        actions={
          <Link
            to={'/ailab/data' as '/'}
            className="inline-flex min-h-11 items-center font-semibold text-primary underline"
          >
            All data challenges
          </Link>
        }
      />
      <Card>
        <p className="whitespace-pre-line text-sm">{c.brief}</p>
        <p className="mt-3 text-sm text-muted-foreground">
          Best score: {c.bestScore ?? 'none yet'}
        </p>
      </Card>
      <div role="tablist" aria-label="Challenge" className="tabs">
        {TABS.map((t, n) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className="tab"
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              const next = TABS[(n + step + TABS.length) % TABS.length];
              if (step && next) setTab(next.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'work' && <Work c={c} />}
        {tab === 'attempts' && <Attempts c={c} />}
        {tab === 'board' && <Board id={c.id} />}
      </div>
    </div>
  );
}
