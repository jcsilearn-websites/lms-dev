import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Card } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState } from '../../shared/ui/states';
import { ailabKeys, sample } from './ailab.api';
import { Split } from './components/lab';
import { ailabMessage } from './words';

function stoppedWords(why: 'budget' | 'unavailable' | 'rate_limited', made: number, of: number) {
  if (why === 'budget') return `Your daily AI calls ran out after ${made}.`;
  const cause =
    why === 'unavailable'
      ? 'The AI model stopped answering. Try again in a moment.'
      : 'You are going too fast. Wait a minute, then run it again.';
  return `${cause} You got ${made} of ${of} answers.`;
}

/** The same prompt several times: what temperature changes. Each run uses one AI call. */
export function SamplingLab() {
  const qc = useQueryClient();
  const id = useId();
  const [prompt, setPrompt] = useState('Suggest a name for a campus coffee shop.');
  const [temperature, setTemperature] = useState(0.8);
  const [runs, setRuns] = useState(3);
  const run = useMutation({
    mutationFn: () => sample({ prompt: prompt.trim(), temperature, runs }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ailabKeys.status }),
  });
  return (
    <Split
      brief={
        <Card title="Sample a prompt">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (prompt.trim()) run.mutate();
            }}
          >
            <div className="space-y-1">
              <label htmlFor={`${id}-p`} className="block text-sm font-semibold">
                Prompt
              </label>
              <textarea
                id={`${id}-p`}
                className="block min-h-28 w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm"
                maxLength={2000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-t`} className="flex justify-between text-sm font-semibold">
                <span>Temperature</span>
                <span className="tabular-nums">{temperature.toFixed(1)}</span>
              </label>
              <input
                id={`${id}-t`}
                type="range"
                className="h-11 w-full accent-primary"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                aria-describedby={`${id}-th`}
                onChange={(e) => setTemperature(Number(e.target.value))}
              />
              <p id={`${id}-th`} className="text-xs text-muted-foreground">
                Low is steady and repeats itself; high is varied and less predictable.
              </p>
            </div>
            <Select
              label="Runs (one AI call each)"
              value={runs}
              onChange={(e) => setRuns(Number(e.target.value))}
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
            <Button type="submit" loading={run.isPending} disabled={!prompt.trim()}>
              Run
            </Button>
          </form>
          {run.isError && <Alert className="mt-3">{ailabMessage(run.error)}</Alert>}
        </Card>
      }
    >
      {!run.data && (
        <EmptyState
          title="No answers yet"
          description="Run your prompt to compare the answers side by side here."
        />
      )}
      {run.data && (
        <Card title="Answers">
          <ol className="space-y-3" aria-live="polite">
            {run.data.runs.map((r, i) => (
              // the text is the model's: shown as text only
              // biome-ignore lint/suspicious/noArrayIndexKey: the runs have no id and never reorder
              <li key={i} className="rounded-md border border-border p-3">
                <p className="whitespace-pre-wrap text-sm">{r.text}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Run {i + 1}: {r.inputTokens} tokens in, {r.outputTokens} tokens out
                </p>
              </li>
            ))}
          </ol>
          {run.data.runs.length < runs && (
            <Alert tone="info" className="mt-3">
              {stoppedWords(run.data.stopped ?? 'budget', run.data.runs.length, runs)}
            </Alert>
          )}
        </Card>
      )}
    </Split>
  );
}
