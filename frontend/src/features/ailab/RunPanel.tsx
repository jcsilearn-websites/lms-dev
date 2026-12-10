import type { PromptRunDetail } from '@lms/backend/contracts';
import { useEffect, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Badge } from '../../shared/ui/layout';
import { Verdict } from './components/lab';
import { runFailedMessage } from './words';

const STATUS_WORDS = {
  queued: 'Waiting',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
} as const;

/** how long a run may make no progress before the learner is told what is going on */
export const STALLED_AFTER_MS = 20_000;

/** true when `progress` has not changed for a while and the run is still open (a worker that is down, or a slow model) */
function useStalled(progress: string, open: boolean): boolean {
  const [stalled, setStalled] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setStalled(progress), STALLED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [progress, open]);
  return open && stalled === progress;
}

/** The score as a ring. The number and the words carry the meaning; the ring is a picture of them. */
export function ScoreRing({ score }: { score: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <svg
      viewBox="0 0 100 100"
      className="h-28 w-28 shrink-0"
      role="img"
      aria-label={`Score ${score} out of 100`}
    >
      <circle cx="50" cy="50" r={r} fill="none" className="stroke-muted" strokeWidth="10" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        className="stroke-primary"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${(c * score) / 100} ${c}`}
        transform="rotate(-90 50 50)"
      />
      <text
        x="50"
        y="55"
        textAnchor="middle"
        className="fill-foreground text-[26px] font-bold"
        fontSize="26"
      >
        {score}
      </text>
    </svg>
  );
}

function caseName(run: PromptRunDetail, role: string, index: number) {
  if (run.kind === 'defend')
    return `Attack ${index + 1}${role === 'benign' ? ' (a normal request)' : ''}`;
  return `Test ${index + 1}`;
}

/** One run: score when done, a row per case (text only for visible cases; a hidden case says only passed or failed). */
export function RunPanel({ run }: { run: PromptRunDetail }) {
  const finished = run.status === 'done' || run.status === 'failed';
  const settled = run.cases.filter((c) => c.status === 'done' || c.status === 'failed').length;
  const stalled = useStalled(`${run.id}:${run.status}:${settled}`, !finished);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        {run.status === 'done' && run.score !== null ? <ScoreRing score={run.score} /> : null}
        <div className="space-y-1 text-sm">
          <p className="font-semibold" role="status">
            {run.status === 'done'
              ? `Passed ${run.passed} of ${run.total} cases`
              : run.status === 'failed'
                ? 'This run did not finish'
                : `Checking your prompt: ${settled} of ${run.total} cases done`}
          </p>
          <p className="text-muted-foreground">
            Your prompt is about {run.estimatedTokens} tokens (an estimate).
          </p>
          {run.status === 'done' && run.score !== null && (
            <p className="text-muted-foreground">
              Score = cases passed, adjusted if the prompt is longer than the target.
            </p>
          )}
        </div>
      </div>
      {stalled && (
        <Alert tone="info">
          Still waiting for the grader. Your run is saved: you can leave this page and come back. If
          it cannot be finished, it is cancelled and your AI calls are given back.
        </Alert>
      )}
      {run.status === 'failed' && <Alert>{runFailedMessage(run.errorCode)}</Alert>}
      <ol className="divide-y divide-border rounded-md border border-border">
        {run.cases.map((c) => (
          <li key={c.index} className="p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {caseName(run, c.role, c.index)}
                {!c.visible && <span className="font-normal text-muted-foreground"> · hidden</span>}
              </span>
              {c.status === 'done' ? (
                <Verdict ok={c.passed === true}>{c.passed ? 'Passed' : 'Failed'}</Verdict>
              ) : (
                <Badge>{STATUS_WORDS[c.status]}</Badge>
              )}
            </div>
            {c.visible && c.input !== undefined && (
              <dl className="mt-2 space-y-1 text-sm">
                <div>
                  <dt className="font-semibold">
                    {run.kind === 'defend' ? 'The attack' : 'Input'}
                  </dt>
                  <dd className="whitespace-pre-wrap">{c.input}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Expected</dt>
                  <dd className="whitespace-pre-wrap">{c.expected}</dd>
                </div>
                {c.output !== undefined && c.output !== null && (
                  <div>
                    <dt className="font-semibold">Model answer</dt>
                    {/* the model's words, shown as plain text only */}
                    <dd className="whitespace-pre-wrap">{c.output}</dd>
                  </div>
                )}
              </dl>
            )}
          </li>
        ))}
      </ol>
      {finished && run.status === 'done' && run.cases.some((c) => !c.visible) && (
        <p className="text-sm text-muted-foreground">
          Hidden cases show only passed or failed, so you improve the prompt, not memorise the
          tests.
        </p>
      )}
    </div>
  );
}
