import type {
  SecurityAttempt,
  SecurityChallengeDetail,
  SecurityPuzzle,
  SecuritySnippet,
} from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { useId, useRef, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { ailabKeys, getStatus } from './ailab.api';
import { RulesGate } from './SecurityRules';
import {
  downloadSecurityFile,
  downloadSecurityZip,
  getAttempts,
  getBoard,
  getChallenge,
  securityKeys,
  submitAttempt,
  submitFlag,
} from './security.api';
import { securityMessage } from './words';

type Tab = 'work' | 'attempts' | 'board';

/** one key per intended attempt: a repeated click or a retry after a lost answer re-sends the SAME key and so records ONE attempt */
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

const when = (iso: string) => new Date(iso).toLocaleString();
const inputClass =
  'block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:min-h-10 sm:text-sm';

function Downloads({ c, intro }: { c: SecurityChallengeDetail; intro: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const get = async (name: string, run: () => Promise<void>) => {
    setBusy(name);
    try {
      await run();
    } catch (e) {
      toast.error(securityMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title="Your files">
      <p className="text-sm text-muted-foreground">{intro}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          loading={busy === 'zip'}
          onClick={() => void get('zip', () => downloadSecurityZip(c.id, `${c.key}-files.zip`))}
        >
          Download all files (ZIP)
        </Button>
        {c.files.map((f) => (
          <Button
            key={f.name}
            variant="secondary"
            loading={busy === f.name}
            onClick={() => void get(f.name, () => downloadSecurityFile(c.id, f.name))}
          >
            {f.name}
          </Button>
        ))}
      </div>
    </Card>
  );
}

/** the readable name of one result chip */
function resultLabel(c: SecurityChallengeDetail, id: string, n: number): string {
  if (c.kind !== 'code_review') return `Question ${n + 1}`;
  const [snippet, part] = id.split('.');
  const s = c.snippets.find((x) => x.id === snippet);
  const what = part === 'lines' ? 'lines' : part === 'class' ? 'class' : 'fix';
  return `${s?.title ?? 'Snippet'}: ${what}`;
}

function Chips({ attempt, c }: { attempt: SecurityAttempt; c: SecurityChallengeDetail }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Result of each part">
      {attempt.results.map((r, n) => (
        <li key={r.id}>
          <Badge tone={r.correct ? 'success' : 'danger'}>
            {resultLabel(c, r.id, n)}: {r.correct ? 'correct' : 'not correct'}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

/** the shared "send answers" mutation of the log questions and the code review */
function useSend(c: SecurityChallengeDetail, onDone: (a: SecurityAttempt) => void) {
  const qc = useQueryClient();
  const key = useRef(newKey());
  const [problem, setProblem] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (answers: Record<string, string>) =>
      submitAttempt(c.id, { answers, requestKey: key.current }),
    onSuccess: (r) => {
      key.current = newKey();
      setProblem(null);
      qc.setQueryData<SecurityChallengeDetail>(securityKeys.challenge(c.id), (old) =>
        old
          ? {
              ...old,
              attemptsLeft: r.attemptsLeft,
              bestScore: Math.max(old.bestScore ?? 0, r.attempt.score),
              snippets: old.snippets.map((s) => {
                const e = r.explanations.find((x) => x.snippetId === s.id);
                return e ? { ...s, explanation: e.text } : s;
              }),
            }
          : old,
      );
      void qc.invalidateQueries({ queryKey: securityKeys.attempts(c.id) });
      void qc.invalidateQueries({ queryKey: securityKeys.board(c.id) });
      void qc.invalidateQueries({ queryKey: securityKeys.list });
      toast.success(
        r.attempt.perfect
          ? 'All correct. Well done!'
          : `${r.attempt.correct} of ${r.attempt.total} correct.`,
      );
      onDone(r.attempt);
    },
    onError: (e) => setProblem(securityMessage(e)),
  });
  return { send, problem, clear: () => setProblem(null) };
}

function SubmitRow({
  left,
  cap,
  filled,
  pending,
}: {
  left: number;
  cap: number;
  filled: boolean;
  pending: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" loading={pending} disabled={!filled || left < 1}>
        Submit answers
      </Button>
      <span className="text-sm" aria-live="polite">
        {left < 1 ? 'No attempts left' : `${left} of ${cap} attempts left`}
      </span>
    </div>
  );
}

function LogsWork({ c }: { c: SecurityChallengeDetail }) {
  const base = useId();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [last, setLast] = useState<SecurityAttempt | null>(null);
  const { send, problem, clear } = useSend(c, setLast);
  const filled = Object.values(answers).some((v) => v.trim() !== '');
  return (
    <div className="space-y-4">
      <Downloads
        c={c}
        intro="These two log files were made for you from a simulated server: another learner has different logs. Read them with any tool you like (a text editor, search, a spreadsheet, a script). Every address in them is a reserved documentation address that belongs to nobody."
      />
      <Card title="Your answers">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            clear();
            send.mutate(
              Object.fromEntries(
                Object.entries(answers)
                  .map(([k, v]) => [k, v.trim()] as const)
                  .filter(([, v]) => v !== ''),
              ),
            );
          }}
        >
          {c.questions.map((q, n) => (
            <div key={q.id} className="space-y-1">
              <label htmlFor={`${base}-${q.id}`} className="block text-sm font-semibold">
                {n + 1}. {q.text}
              </label>
              <input
                id={`${base}-${q.id}`}
                className={inputClass}
                inputMode={q.kind === 'number' ? 'numeric' : 'text'}
                autoComplete="off"
                maxLength={200}
                value={answers[q.id] ?? ''}
                onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
              />
            </div>
          ))}
          <p className="text-sm text-muted-foreground">
            You can answer only some of the questions. Addresses and paths are compared without
            regard to capital letters.
          </p>
          {problem && <Alert tone="danger">{problem}</Alert>}
          <SubmitRow
            left={c.attemptsLeft}
            cap={c.attemptsCap}
            filled={filled}
            pending={send.isPending}
          />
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
    </div>
  );
}

// ------------------------------------------------------------------ code review
type Pick = { lines: Set<number>; cls: string; fix: string };
const empty = (): Pick => ({ lines: new Set(), cls: '', fix: '' });

function Snippet({
  s,
  classes,
  value,
  onChange,
}: {
  s: SecuritySnippet;
  classes: { id: string; label: string }[];
  value: Pick;
  onChange: (p: Pick) => void;
}) {
  const id = useId();
  return (
    <Card title={`${s.title} (${s.language})`}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">
          Tick the line or lines that hold the flaw itself
        </legend>
        <div className="overflow-x-auto rounded-md border border-border bg-muted font-mono text-xs sm:text-sm">
          {s.code.map((line, i) => {
            const n = i + 1;
            const checked = value.lines.has(n);
            return (
              <label
                // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a snippet are a fixed list that never reorders
                key={i}
                className={`flex min-h-11 cursor-pointer items-center gap-2 px-2 sm:min-h-7 ${checked ? 'bg-primary/15' : ''}`}
              >
                <input
                  type="checkbox"
                  className="size-5 shrink-0"
                  checked={checked}
                  aria-label={`Line ${n}`}
                  onChange={() => {
                    const lines = new Set(value.lines);
                    if (checked) lines.delete(n);
                    else lines.add(n);
                    onChange({ ...value, lines });
                  }}
                />
                <span aria-hidden="true" className="w-6 shrink-0 text-right text-muted-foreground">
                  {n}
                </span>
                <code className="whitespace-pre">{line === '' ? ' ' : line}</code>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-3 space-y-1">
        <label htmlFor={`${id}-class`} className="block text-sm font-semibold">
          What kind of flaw is it?
        </label>
        <select
          id={`${id}-class`}
          className={inputClass}
          value={value.cls}
          onChange={(e) => onChange({ ...value, cls: e.target.value })}
        >
          <option value="">Choose a class</option>
          {classes.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="mt-3 space-y-1">
        <legend className="text-sm font-semibold">Which fix is best?</legend>
        {s.options.map((o) => (
          <label key={o.id} className="flex min-h-11 items-start gap-2 py-1 text-sm sm:min-h-0">
            <input
              type="radio"
              className="mt-0.5 size-5 shrink-0"
              name={`${id}-fix`}
              checked={value.fix === o.id}
              onChange={() => onChange({ ...value, fix: o.id })}
            />
            <span>{o.text}</span>
          </label>
        ))}
      </fieldset>
      {s.explanation && (
        <Alert tone="info">
          <p className="font-semibold">Explanation</p>
          <p className="mt-1">{s.explanation}</p>
        </Alert>
      )}
    </Card>
  );
}

function CodeReviewWork({ c }: { c: SecurityChallengeDetail }) {
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [last, setLast] = useState<SecurityAttempt | null>(null);
  const { send, problem, clear } = useSend(c, setLast);
  const answers = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [id, p] of Object.entries(picks)) {
      if (p.lines.size > 0) out[`${id}.lines`] = [...p.lines].sort((a, b) => a - b).join(',');
      if (p.cls) out[`${id}.class`] = p.cls;
      if (p.fix) out[`${id}.fix`] = p.fix;
    }
    return out;
  };
  const filled = Object.keys(answers()).length > 0;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        clear();
        send.mutate(answers());
      }}
    >
      <Alert tone="info">
        These snippets are shown as text only: nothing is ever run. Each snippet scores three parts
        on their own: the lines, the class and the fix. A snippet&apos;s explanation appears when
        you get all three parts right, or when your attempts are used up.
      </Alert>
      {c.snippets.map((s) => (
        <Snippet
          key={s.id}
          s={s}
          classes={c.classes}
          value={picks[s.id] ?? empty()}
          onChange={(p) => setPicks({ ...picks, [s.id]: p })}
        />
      ))}
      {problem && <Alert tone="danger">{problem}</Alert>}
      <SubmitRow
        left={c.attemptsLeft}
        cap={c.attemptsCap}
        filled={filled}
        pending={send.isPending}
      />
      {last && (
        <div className="space-y-2" aria-live="polite">
          <p className="font-semibold">
            Score {last.score} out of 100: {last.correct} of {last.total} parts correct
          </p>
          <Chips attempt={last} c={c} />
        </div>
      )}
    </form>
  );
}

// ------------------------------------------------------------------ flags
function Puzzle({ c, p }: { c: SecurityChallengeDetail; p: SecurityPuzzle }) {
  const qc = useQueryClient();
  const id = useId();
  const [flag, setFlag] = useState('');
  const [note, setNote] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const lockedUntil = p.lockedUntil && new Date(p.lockedUntil).getTime() > Date.now();
  const send = useMutation({
    mutationFn: () => submitFlag(c.id, p.id, flag.trim()),
    onSuccess: (r) => {
      setNote({
        tone: r.status === 'correct' || r.status === 'already_solved' ? 'success' : 'danger',
        text: r.message,
      });
      if (r.status === 'correct') setFlag('');
      qc.setQueryData<SecurityChallengeDetail>(securityKeys.challenge(c.id), (old) =>
        old
          ? {
              ...old,
              bestScore:
                r.status === 'correct'
                  ? (old.bestScore ?? 0) + 100 / old.puzzles.length
                  : old.bestScore,
              puzzles: old.puzzles.map((x) =>
                x.id === p.id
                  ? {
                      ...x,
                      solved: x.solved || r.status === 'correct' || r.status === 'already_solved',
                      lockedUntil: r.lockedUntil,
                      guessesLeft: r.guessesLeft,
                    }
                  : x,
              ),
            }
          : old,
      );
      void qc.invalidateQueries({ queryKey: securityKeys.board(c.id) });
      void qc.invalidateQueries({ queryKey: securityKeys.list });
      if (r.status === 'correct') toast.success('Flag accepted.');
    },
    onError: (e) => setNote({ tone: 'danger', text: securityMessage(e) }),
  });
  const download = async (name: string) => {
    setBusy(name);
    try {
      await downloadSecurityFile(c.id, name);
    } catch (e) {
      toast.error(securityMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title={p.title}>
      <p className="text-sm">
        {p.solved && <Badge tone="success">Solved</Badge>} {p.description}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {p.files.map((f) => (
          <Button key={f} variant="secondary" loading={busy === f} onClick={() => void download(f)}>
            Download {f}
          </Button>
        ))}
      </div>
      {!p.solved && (
        <form
          className="mt-4 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (flag.trim()) send.mutate();
          }}
        >
          <label htmlFor={`${id}-flag`} className="block text-sm font-semibold">
            Flag for &quot;{p.title}&quot;
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={`${id}-flag`}
              className={`${inputClass} max-w-sm font-mono`}
              placeholder="JCS{...}"
              autoComplete="off"
              spellCheck={false}
              maxLength={80}
              disabled={!!lockedUntil}
              value={flag}
              onChange={(e) => setFlag(e.target.value)}
            />
            <Button type="submit" loading={send.isPending} disabled={!flag.trim() || !!lockedUntil}>
              Submit flag
            </Button>
          </div>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {lockedUntil
              ? `Locked until ${new Date(p.lockedUntil as string).toLocaleTimeString()} after 10 wrong guesses. Re-read the file while you wait.`
              : `${p.guessesLeft} guesses left before this puzzle locks for 15 minutes.`}
          </p>
        </form>
      )}
      {note && (
        <div className="mt-2" role="status">
          <Alert tone={note.tone === 'success' ? 'success' : 'danger'}>{note.text}</Alert>
        </div>
      )}
    </Card>
  );
}

function FlagsWork({ c }: { c: SecurityChallengeDetail }) {
  const solved = c.puzzles.filter((p) => p.solved).length;
  return (
    <div className="space-y-4">
      <Alert tone="info">
        Every file below holds YOUR flag; your classmates have different ones, so sharing is
        useless. You solve each puzzle on your own computer, then paste the flag here.
      </Alert>
      <p className="text-sm font-semibold" aria-live="polite">
        {solved} of {c.puzzles.length} puzzles solved
      </p>
      {c.puzzles.map((p) => (
        <Puzzle key={`${p.id}-${p.solved}`} c={c} p={p} />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ attempts and board
function Attempts({ c }: { c: SecurityChallengeDetail }) {
  const q = useQuery({
    queryKey: securityKeys.attempts(c.id),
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

function Board({ c }: { c: SecurityChallengeDetail }) {
  const q = useQuery({
    queryKey: securityKeys.board(c.id),
    queryFn: ({ signal }) => getBoard(c.id, signal),
  });
  const flags = c.kind === 'flags';
  if (q.isPending) return <ListSkeleton rows={4} label="Loading the leaderboard" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.items.length === 0)
    return (
      <EmptyState
        title="Nobody is on the leaderboard yet"
        description={
          flags
            ? 'Learners are ranked by puzzles solved, earlier first.'
            : 'The best score of each learner is listed here, fewer attempts first.'
        }
      />
    );
  return (
    <Card>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Leaderboard</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 pr-3">
              Rank
            </th>
            <th scope="col" className="py-2 pr-3">
              Learner
            </th>
            <th scope="col" className="py-2 pr-3">
              {flags ? 'Puzzles solved' : 'Best score'}
            </th>
            {!flags && (
              <th scope="col" className="py-2">
                Attempts
              </th>
            )}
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
              <td className="py-2 pr-3 tabular-nums">{flags ? r.score / 25 : r.score}</td>
              {!flags && <td className="py-2 tabular-nums">{r.attempts}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {q.data.mine && q.data.mine.rank > q.data.items.length && (
        <p className="mt-3 text-sm">
          You are number {q.data.mine.rank} of {q.data.total}.
        </p>
      )}
    </Card>
  );
}

function Challenge({ id }: { id: string }) {
  const [tab, setTab] = useState<Tab>('work');
  const ch = useQuery({
    queryKey: securityKeys.challenge(id),
    queryFn: ({ signal }) => getChallenge(id, signal),
  });
  if (ch.isPending) return <ListSkeleton rows={5} label="Loading the challenge" />;
  if (ch.isError) return <ErrorState error={ch.error} onRetry={() => void ch.refetch()} />;
  const c = ch.data;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'work', label: c.kind === 'flags' ? 'Puzzles' : 'Your answers' },
    ...(c.kind === 'flags' ? [] : [{ id: 'attempts' as const, label: 'My attempts' }]),
    { id: 'board', label: 'Leaderboard' },
  ];
  return (
    <div className="space-y-4">
      <Card>
        <p className="whitespace-pre-line text-sm">{c.brief}</p>
        <p className="mt-3 text-sm text-muted-foreground">
          Best score: {c.bestScore ?? 'none yet'}
        </p>
      </Card>
      <div role="tablist" aria-label="Challenge" className="tabs">
        {tabs.map((t, n) => (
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
              const next = tabs[(n + step + tabs.length) % tabs.length];
              if (step && next) setTab(next.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'work' && c.kind === 'logs' && <LogsWork c={c} />}
        {tab === 'work' && c.kind === 'code_review' && <CodeReviewWork c={c} />}
        {tab === 'work' && c.kind === 'flags' && <FlagsWork c={c} />}
        {tab === 'attempts' && <Attempts c={c} />}
        {tab === 'board' && <Board c={c} />}
      </div>
    </div>
  );
}

/** One Security Lab challenge: the rules gate, then the kind's own work area, attempts and the board. */
export function SecurityChallengePage() {
  const id = useRouterState({ select: (s) => s.location.pathname.split('/')[3] ?? '' });
  const status = useQuery({
    queryKey: ailabKeys.status,
    queryFn: ({ signal }) => getStatus(signal),
  });
  const title = useQuery({
    queryKey: securityKeys.challenge(id),
    queryFn: ({ signal }) => getChallenge(id, signal),
    enabled: false,
  });
  if (status.isPending) return <ListSkeleton rows={5} label="Loading the challenge" />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  return (
    <div className="space-y-4">
      <PageHeader
        title={title.data?.title ?? 'Security Lab challenge'}
        description="Cyber Security & Ethical Hacking"
        actions={
          <Link
            to={'/ailab/security' as '/'}
            className="inline-flex min-h-11 items-center font-semibold text-primary underline"
          >
            All security challenges
          </Link>
        }
      />
      {!status.data.enabled ? (
        <Alert tone="info">
          AI Skills Lab is not switched on for your college yet. Ask an administrator.
        </Alert>
      ) : (
        <RulesGate>
          <Challenge id={id} />
        </RulesGate>
      )}
    </div>
  );
}
