import type { AskResult, EvaluateResult, RagParams } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { Card } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ScrollRegion } from '../analytics/ScrollRegion';
import { ailabKeys, askCorpus, evaluateCorpus, getLeaderboard, listCorpora } from './ailab.api';
import { Split, Verdict } from './components/lab';
import { ailabMessage } from './words';

const LIMITS = {
  chunkSize: { min: 200, max: 1500, step: 50 },
  overlap: { min: 0, max: 300, step: 10 },
  topK: { min: 1, max: 10, step: 1 },
};

function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  hint: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="flex justify-between text-sm font-semibold">
        <span>{label}</span>
        <span className="tabular-nums">{value}</span>
      </label>
      <input
        id={id}
        type="range"
        className="h-11 w-full accent-primary"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

/** hits / total as a ring, with the numbers in words beside it. */
function Ring({ hits, total }: { hits: number; total: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const share = total === 0 ? 0 : hits / total;
  return (
    <div className="flex items-center gap-4">
      <svg
        viewBox="0 0 100 100"
        width="96"
        height="96"
        role="img"
        aria-label={`${hits} of ${total} questions answered`}
      >
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="10" className="stroke-muted" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          className="stroke-primary"
          strokeDasharray={`${c * share} ${c}`}
          transform="rotate(-90 50 50)"
        />
        <text x="50" y="56" textAnchor="middle" className="fill-foreground text-[22px] font-bold">
          {hits}/{total}
        </text>
      </svg>
      <p className="text-sm">
        The right passage was found for <strong>{hits}</strong> of <strong>{total}</strong> test
        questions.
      </p>
    </div>
  );
}

function Results({ result }: { result: EvaluateResult }) {
  return (
    <div className="space-y-4" aria-live="polite">
      <Ring hits={result.hits} total={result.total} />
      <p className="text-xs text-muted-foreground">
        {result.chunkCount} chunks. Questions marked hidden count in your score, but their wording
        and answers stay private.
      </p>
      <ol className="divide-y divide-border rounded-md border border-border">
        {result.questions.map((q) => (
          <li key={q.index} className="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Verdict ok={q.hit}>{q.hit ? 'Found' : 'Missed'}</Verdict>
              <span className="text-sm font-medium">
                {q.visible ? q.question : `Hidden question ${q.index + 1}`}
              </span>
            </div>
            {q.visible && (
              <details className="mt-2 text-sm">
                <summary className="min-h-11 cursor-pointer py-2">
                  What it should find, and what was found
                </summary>
                <p className="mb-2">
                  <span className="font-semibold">Expected text: </span>
                  {q.expectedSnippet}
                </p>
                <ol className="list-decimal space-y-1 pl-5">
                  {(q.chunkPreviews ?? []).map((p) => (
                    <li key={p.rank}>{p.preview}</li>
                  ))}
                </ol>
              </details>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Answer({ out }: { out: AskResult }) {
  const [open, setOpen] = useState<number | null>(null);
  // citations are plain numbers in the text; the buttons below open the chunk. Model text is only ever text.
  return (
    <div className="space-y-3" aria-live="polite">
      <p className="whitespace-pre-wrap rounded-md border border-border p-3 text-sm">
        {out.answer}
      </p>
      {out.cached && (
        <p className="text-xs text-muted-foreground">
          Same question as before: no new AI call was used.
        </p>
      )}
      {out.citations.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">Sources:</span>
          {out.citations.map((n) => (
            <button
              key={n}
              type="button"
              aria-expanded={open === n}
              className="min-h-11 min-w-11 rounded-full border border-primary-line bg-primary-soft px-3 text-sm font-semibold"
              onClick={() => setOpen(open === n ? null : n)}
            >
              [{n}]
            </button>
          ))}
        </div>
      )}
      {open !== null &&
        out.chunks
          .filter((c) => c.n === open)
          .map((c) => (
            <blockquote key={c.n} className="border-l-4 border-primary-line pl-3 text-sm">
              <p className="font-semibold">{c.documentTitle}</p>
              <p>{c.text}</p>
            </blockquote>
          ))}
    </div>
  );
}

/** Choose chunking and retrieval, evaluate (no AI call), ask a question, see the leaderboard. */
export function RagLab() {
  const qc = useQueryClient();
  const corpora = useQuery({
    queryKey: ailabKeys.corpora,
    queryFn: ({ signal }) => listCorpora(signal),
  });
  const [chosen, setChosen] = useState('');
  const [params, setParams] = useState<RagParams>({ chunkSize: 600, overlap: 50, topK: 3 });
  const [question, setQuestion] = useState('');
  const corpusId = chosen || corpora.data?.items[0]?.id || '';

  const evaluate = useMutation({
    mutationFn: () => evaluateCorpus(corpusId, params),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ailabKeys.leaderboard(corpusId) }),
  });
  const ask = useMutation({
    mutationFn: () => askCorpus(corpusId, question.trim(), params),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ailabKeys.status }),
    onError: () => void qc.invalidateQueries({ queryKey: ailabKeys.status }),
  });
  const board = useQuery({
    queryKey: ailabKeys.leaderboard(corpusId),
    queryFn: ({ signal }) => getLeaderboard(corpusId, signal),
    enabled: corpusId !== '',
  });

  if (corpora.isPending) return <ListSkeleton rows={4} label="Loading the document collections" />;
  if (corpora.isError)
    return <ErrorState error={corpora.error} onRetry={() => void corpora.refetch()} />;
  if (corpora.data.items.length === 0)
    return (
      <EmptyState
        title="No document collection yet"
        description="An administrator adds a collection of documents and test questions under Manage the lab."
      />
    );
  const overlapTooBig = params.overlap >= params.chunkSize;

  return (
    <Split
      brief={
        <Card title="1. Choose your settings">
          <div className="space-y-4">
            <Select
              label="Document collection"
              value={corpusId}
              onChange={(e) => {
                setChosen(e.target.value);
                evaluate.reset();
                ask.reset();
              }}
            >
              {corpora.data.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
            <Slider
              label="Chunk size (characters)"
              {...LIMITS.chunkSize}
              value={params.chunkSize}
              onChange={(chunkSize) => setParams({ ...params, chunkSize })}
              hint="Documents are cut into pieces of about this size. Too small loses context; too big hides the answer among other text."
            />
            <Slider
              label="Overlap (characters)"
              {...LIMITS.overlap}
              value={params.overlap}
              onChange={(overlap) => setParams({ ...params, overlap })}
              hint="How much of the end of one piece is repeated at the start of the next. It must stay below the chunk size."
            />
            <Slider
              label="Top-k (pieces retrieved)"
              {...LIMITS.topK}
              value={params.topK}
              onChange={(topK) => setParams({ ...params, topK })}
              hint="How many pieces are handed to the assistant."
            />
            {overlapTooBig && <Alert>Overlap must be smaller than the chunk size.</Alert>}
            <Button
              loading={evaluate.isPending}
              disabled={overlapTooBig || corpusId === ''}
              onClick={() => evaluate.mutate()}
            >
              Evaluate
            </Button>
            {evaluate.isError && <Alert>{ailabMessage(evaluate.error)}</Alert>}
          </div>
        </Card>
      }
    >
      {evaluate.data && (
        <Card title="Your result">
          <Results result={evaluate.data} />
        </Card>
      )}

      <Card title="2. Try it">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (question.trim() && !overlapTooBig) ask.mutate();
          }}
        >
          <Field
            label="Ask the documents a question"
            value={question}
            maxLength={500}
            hint="Uses one AI call. It answers only from the pieces retrieved with your settings."
            onChange={(e) => setQuestion(e.target.value)}
          />
          <Button
            type="submit"
            loading={ask.isPending}
            disabled={!question.trim() || overlapTooBig}
          >
            Ask
          </Button>
        </form>
        {ask.isError && <Alert className="mt-3">{ailabMessage(ask.error)}</Alert>}
        {ask.data && (
          <div className="mt-3">
            <Answer out={ask.data} />
          </div>
        )}
      </Card>

      <Card title="Leaderboard">
        {board.isPending && <ListSkeleton rows={3} label="Loading the leaderboard" />}
        {board.isError && <ErrorState error={board.error} onRetry={() => void board.refetch()} />}
        {board.data && board.data.items.length === 0 && (
          <EmptyState title="No scores yet" description="Evaluate to put your best score here." />
        )}
        {board.data && board.data.items.length > 0 && (
          <ScrollRegion label="Leaderboard">
            <table className="w-full text-sm">
              <caption className="sr-only">Best score of each learner for this collection</caption>
              <thead>
                <tr className="border-b border-border text-left">
                  <th scope="col" className="px-3 py-2">
                    Rank
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Learner
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Found
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Top-k
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Chunk size
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {board.data.items.map((r) => (
                  <tr key={r.rank} className={r.me ? 'bg-primary-soft font-semibold' : undefined}>
                    <td className="px-3 py-2 tabular-nums">{r.rank}</td>
                    <td className="px-3 py-2">{r.me ? `${r.name} (you)` : r.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.hits}/{r.of}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.topK}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.chunkSize}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </Card>
    </Split>
  );
}
