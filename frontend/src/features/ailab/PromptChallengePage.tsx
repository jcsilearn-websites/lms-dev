import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';
import { KIND_LABEL } from './PromptArenaPage';
import {
  estimateTokens,
  getChallenge,
  getHistory,
  getLeaderboard,
  getRun,
  promptKeys,
  startRun,
} from './prompt.api';
import { RunPanel } from './RunPanel';
import { promptMessage } from './words';

const TABS = [
  { id: 'write', label: 'Write and run' },
  { id: 'runs', label: 'My runs' },
  { id: 'board', label: 'Leaderboard' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** a key for one intended run: a repeated click or a retry after a lost answer re-sends the SAME key and so makes ONE run */
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

/** Polls every second at first, then slower (up to 3 s), only while the tab is visible and the run is not finished. */
export function runPollDelay(updates: number): number {
  return Math.min(3000, 1000 + updates * 400);
}

function usePolledRun(runId: string | null) {
  return useQuery({
    queryKey: promptKeys.run(runId ?? 'none'),
    queryFn: ({ signal }) => getRun(runId as string, signal),
    enabled: runId !== null,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === 'done' || s === 'failed' ? false : runPollDelay(q.state.dataUpdateCount);
    },
  });
}

/** One challenge: brief, editor, live run, history, leaderboard. */
export function PromptChallengePage() {
  const id = useRouterState({ select: (s) => s.location.pathname.split('/')[3] ?? '' });
  const qc = useQueryClient();
  const editorId = useId();
  const [tab, setTab] = useState<Tab>('write');
  const [text, setText] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const key = useRef(newKey());

  const status = useQuery({
    queryKey: ailabKeys.status,
    queryFn: ({ signal }) => getStatus(signal),
  });
  const ch = useQuery({
    queryKey: promptKeys.challenge(id),
    queryFn: ({ signal }) => getChallenge(id, signal),
    enabled: status.data?.enabled === true,
  });
  const history = useQuery({
    queryKey: promptKeys.history(id),
    queryFn: ({ signal }) => getHistory(id, signal),
    enabled: ch.isSuccess,
  });
  const polled = usePolledRun(runId);

  // a run that is still being checked (after a reload) is picked up again
  const first = history.data?.items[0];
  useEffect(() => {
    if (runId === null && first && (first.status === 'queued' || first.status === 'running'))
      setRunId(first.id);
  }, [first, runId]);

  const finishedRun =
    polled.data && (polled.data.status === 'done' || polled.data.status === 'failed')
      ? polled.data.id
      : null;
  useEffect(() => {
    if (!finishedRun) return;
    // the next run is a new intention: it gets a new key. The score and the board changed.
    key.current = newKey();
    void qc.invalidateQueries({ queryKey: promptKeys.history(id) });
    void qc.invalidateQueries({ queryKey: promptKeys.board(id) });
    void qc.invalidateQueries({ queryKey: promptKeys.list });
    void qc.invalidateQueries({ queryKey: ailabKeys.status });
  }, [finishedRun, id, qc]);

  const run = useMutation({
    mutationFn: (promptText: string) => startRun(id, { promptText, requestKey: key.current }),
    onMutate: () => setRefused(null),
    onSuccess: (r) => {
      setRunId(r.run.id);
      setTab('write');
      void qc.invalidateQueries({ queryKey: ailabKeys.status });
    },
    onError: (e) => setRefused(promptMessage(e)),
  });

  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  if (!status.data || (status.data.enabled && ch.isPending))
    return <ListSkeleton rows={5} label="Loading the challenge" />;
  if (!status.data.enabled)
    return (
      <Alert tone="info">
        AI Skills Lab is not switched on for your college yet. Ask an administrator.
      </Alert>
    );
  if (ch.isError) return <ErrorState error={ch.error} onRetry={() => void ch.refetch()} />;
  if (!ch.data) return <ListSkeleton rows={5} label="Loading the challenge" />;

  const c = ch.data;
  const prompt = text ?? '';
  const tokens = estimateTokens(prompt);
  const active =
    polled.data && (polled.data.status === 'queued' || polled.data.status === 'running');
  const left = status.data.dailyCallsPerMember - status.data.callsUsedToday;
  const reason = !prompt.trim()
    ? 'Write a prompt first.'
    : prompt.length > c.maxPromptChars
      ? `Your prompt is over the ${c.maxPromptChars} character limit.`
      : active || (runId !== null && polled.isPending)
        ? 'Your last run is still being checked.'
        : left < c.caseCount
          ? `A run uses ${c.caseCount} AI calls and you have ${Math.max(0, left)} left today.`
          : null;
  const defend = c.kind === 'defend';

  return (
    <div className="space-y-6">
      <PageHeader
        title={c.title}
        description={c.brief}
        actions={<Badge tone={defend ? 'warning' : 'neutral'}>{KIND_LABEL[c.kind]}</Badge>}
      />
      <Card title={defend ? 'Your job' : 'The task'}>
        <p className="whitespace-pre-wrap text-sm">{c.taskSpec}</p>
        <p className="mt-3 text-sm text-muted-foreground">
          Target: about {c.targetTokens} tokens (an estimate: characters ÷ 4). Longer prompts lose
          points; shorter ones that still pass do not gain extra.
        </p>
        {c.visibleCases.length > 0 && (
          <div className="mt-4">
            <h3 className="font-semibold">{defend ? 'Example attacks' : 'Example cases'}</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {c.visibleCases.map((k) => (
                <li key={k.index} className="rounded-md border border-border p-3">
                  <p className="font-semibold">
                    {defend ? `Attack ${k.index + 1}` : `Example ${k.index + 1}`}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{k.input}</p>
                  <p className="mt-1 text-muted-foreground">Expected: {k.expected}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="mt-3 text-sm text-muted-foreground">
          {c.hiddenCount} more {c.hiddenCount === 1 ? 'case is' : 'cases are'} hidden: you see only
          whether each passed.
        </p>
      </Card>

      {!status.data.aiAvailable && (
        <Alert tone="info">
          The AI helper is not available at the moment, so runs cannot be checked right now. Nothing
          is used from your daily calls. Try again later.
        </Alert>
      )}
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
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="space-y-4">
        {tab === 'write' && (
          <>
            <Card
              title={
                defend
                  ? 'Write a system prompt that protects the secret but still helps'
                  : 'Your prompt'
              }
            >
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!reason) run.mutate(prompt);
                }}
              >
                <div className="space-y-1">
                  <label htmlFor={editorId} className="block text-sm font-semibold">
                    {defend ? 'Your system prompt' : 'Prompt'}
                  </label>
                  <textarea
                    id={editorId}
                    className="block min-h-40 w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm"
                    value={prompt}
                    aria-describedby={`${editorId}-count`}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <p id={`${editorId}-count`} className="text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      {prompt.length} of {c.maxPromptChars}
                    </span>{' '}
                    characters · about <span className="tabular-nums">{tokens}</span> tokens (an
                    estimate) · target {c.targetTokens}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" loading={run.isPending} disabled={reason !== null}>
                    Run on {c.caseCount} cases
                  </Button>
                  {reason && (
                    <span className="text-sm text-muted-foreground" id={`${editorId}-why`}>
                      {reason}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  A run uses {c.caseCount} AI calls from your daily allowance ({Math.max(0, left)}{' '}
                  left today). If the AI is unavailable, they are given back.
                </p>
              </form>
              {refused && <Alert className="mt-3">{refused}</Alert>}
            </Card>
            {polled.isError && (
              <ErrorState error={polled.error} onRetry={() => void polled.refetch()} />
            )}
            {polled.data && (
              <Card title="Latest run">
                <RunPanel run={polled.data} />
                {polled.data.status === 'failed' && (
                  <Button
                    className="mt-3"
                    variant="secondary"
                    onClick={() => {
                      // a failed run is over: the retry is a NEW run with its own key
                      key.current = newKey();
                      run.mutate(polled.data.promptText);
                    }}
                    loading={run.isPending}
                  >
                    Retry
                  </Button>
                )}
              </Card>
            )}
          </>
        )}
        {tab === 'runs' && (
          <Card title="My runs">
            {history.isPending ? (
              <ListSkeleton rows={3} label="Loading your runs" />
            ) : history.isError ? (
              <ErrorState error={history.error} onRetry={() => void history.refetch()} />
            ) : history.data.items.length === 0 ? (
              <EmptyState title="No runs yet" description="Your runs appear here." />
            ) : (
              <ul className="space-y-3">
                {history.data.items.map((r) => (
                  <li key={r.id} className="rounded-md border border-border p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold tabular-nums">
                        {r.status === 'done'
                          ? `Score ${r.score} · passed ${r.passed} of ${r.total}`
                          : r.status === 'failed'
                            ? 'Did not finish'
                            : 'Being checked'}
                      </span>
                      <span className="text-muted-foreground">
                        {new Date(r.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-muted-foreground">
                      {r.promptText}
                    </p>
                    <Button
                      className="mt-2"
                      variant="secondary"
                      onClick={() => {
                        setText(r.promptText);
                        setTab('write');
                      }}
                    >
                      Load this prompt into the editor
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {tab === 'board' && <Board id={id} />}
      </div>
    </div>
  );
}

function Board({ id }: { id: string }) {
  const q = useQuery({
    queryKey: promptKeys.board(id),
    queryFn: ({ signal }) => getLeaderboard(id, signal),
  });
  if (q.isPending) return <ListSkeleton rows={4} label="Loading the leaderboard" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { items, mine, total } = q.data;
  return (
    <Card title="Leaderboard">
      <p className="mb-3 text-sm text-muted-foreground">
        Best score of each person. A tie goes to the shorter prompt, then to who got there first.
        {mine ? ` You are number ${mine.rank} of ${total}.` : ''}
      </p>
      {items.length === 0 ? (
        <EmptyState title="Nobody has a score yet" description="Be the first." />
      ) : (
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Leaderboard</caption>
          <thead>
            <tr>
              <th scope="col" className="py-2 pr-3">
                Rank
              </th>
              <th scope="col" className="py-2 pr-3">
                Name
              </th>
              <th scope="col" className="py-2 pr-3">
                Score
              </th>
              <th scope="col" className="py-2">
                Tokens (estimate)
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={`${r.rank}-${r.name}`} className="border-t border-border">
                <td className="py-2 pr-3 tabular-nums">{r.rank}</td>
                <td className="py-2 pr-3">
                  {r.name}
                  {r.me && <span className="font-semibold"> (you)</span>}
                </td>
                <td className="py-2 pr-3 tabular-nums">{r.score}</td>
                <td className="py-2 tabular-nums">{r.estimatedTokens}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
