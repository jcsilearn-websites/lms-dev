import type { ScriptDto } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { RichTextView } from '../../shared/richtext/RichTextView';
import { Button } from '../../shared/ui/button';
import { Badge, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { SavedRecording } from '../assessments/exam/types/SpeakingInput';
import { typeName } from '../assessments/labels';
import { gradeWith, script, trainerKeys } from './trainer.api';
import { when } from './words';

type Question = ScriptDto['questions'][number];

/** One attempt: every answer a person marks, with its criteria; what the machine scored is only counted. */
export function AttemptPage() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [, , offeringId = '', attemptId = ''] = path.split('/').filter(Boolean);
  const attempt = useQuery({
    queryKey: trainerKeys.script(offeringId, attemptId),
    queryFn: ({ signal }) => script(offeringId, attemptId, signal),
  });
  const back = (
    <Link to={'/trainer' as '/'} className="text-sm font-semibold text-primary underline">
      Back to the queue
    </Link>
  );
  if (attempt.isPending) return <ListSkeleton rows={4} label="Loading the attempt" />;
  if (attempt.isError)
    return (
      <div className="space-y-3">
        {back}
        <ErrorState error={attempt.error} onRetry={() => void attempt.refetch()} />
      </div>
    );
  const { attempt: a, questions } = attempt.data;
  const mine = questions.filter((q) => q.state !== 'na');
  const waiting = mine.filter((q) => q.state === 'pending').length;
  return (
    <div className="space-y-4">
      {back}
      <PageHeader
        title={`${a.learnerName}: attempt ${a.attemptNo}`}
        description={
          waiting > 0
            ? `${waiting} ${waiting === 1 ? 'answer waits' : 'answers wait'} for a grade. The score is shown to nobody as final until every one is marked.`
            : `Everything is marked: ${a.score ?? 0} of ${a.maxScore ?? 0} points.`
        }
      />
      {questions.length > mine.length && (
        <p className="text-sm text-muted-foreground">
          {questions.length - mine.length} other{' '}
          {questions.length - mine.length === 1 ? 'question was' : 'questions were'} scored
          automatically.
        </p>
      )}
      {mine.length === 0 ? (
        <EmptyState title="Nothing in this attempt needs a person" />
      ) : (
        <ol className="space-y-4">
          {mine.map((q) => (
            <li key={`${q.position}-${q.state}-${q.gradedAt ?? ''}`}>
              <Answer offeringId={offeringId} attemptId={attemptId} q={q} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Answer({
  offeringId,
  attemptId,
  q,
}: {
  offeringId: string;
  attemptId: string;
  q: Question;
}) {
  const qc = useQueryClient();
  const criteria = q.criteria ?? [];
  const [chosen, setChosen] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(q.rubric ?? {}).map(([c, v]) => [c, v.levelId])),
  );
  const [score, setScore] = useState(q.score?.toString() ?? '');
  const [feedback, setFeedback] = useState(q.feedback ?? '');
  const byRubric = criteria.length > 0;
  const ready = byRubric
    ? criteria.every((c) => chosen[c.id])
    : score.trim() !== '' && Number(score) >= 0 && Number(score) <= q.points;
  const save = useMutation({
    mutationFn: () =>
      gradeWith(offeringId, attemptId, q.position, {
        ...(byRubric ? { rubric: chosen } : { score: Number(score) }),
        feedback: feedback.trim() || null,
      }),
    onSuccess: async (r) => {
      toast.success(
        r.attemptStatus === 'graded'
          ? 'Saved. The whole attempt is now marked.'
          : `Saved. ${r.pendingManual} still to grade.`,
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: trainerKeys.script(offeringId, attemptId) }),
        qc.invalidateQueries({ queryKey: trainerKeys.queues }),
      ]);
    },
    onError: (err) => toast.error(describeError(err)),
  });
  const text = q.answer?.t;
  const words = text?.trim() ? text.trim().split(/\s+/).length : 0;
  const title = `Question ${q.position}`;
  return (
    <section className="card space-y-3 p-4 sm:p-6" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {title} · {typeName(q.type)}
        </h2>
        <Badge tone={q.state === 'graded' ? 'success' : 'warning'}>
          {q.state === 'graded' ? `${q.score} of ${q.points} points` : 'Waiting for a grade'}
        </Badge>
      </div>
      {q.state === 'graded' && q.gradedAt && (
        <p className="text-sm text-muted-foreground">
          Graded by {q.gradedByName ?? 'a former user'} on {when(q.gradedAt)}
        </p>
      )}
      <RichTextView doc={q.stem} />
      {q.answer?.r ? (
        <SavedRecording
          offeringId={offeringId}
          recordingId={q.answer.r}
          button="Play the spoken answer"
          label={`Spoken answer to question ${q.position}`}
        />
      ) : text ? (
        <div className="space-y-1">
          <p className="whitespace-pre-wrap break-words rounded-md border border-border p-3 text-sm">
            {text}
          </p>
          <p className="text-xs text-muted-foreground">
            {words} {words === 1 ? 'word' : 'words'}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No answer was given.</p>
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        {byRubric ? (
          criteria.map((c) => (
            <fieldset key={c.id} className="space-y-1">
              <legend className="font-medium">{c.title}</legend>
              {c.description && <p className="text-sm text-muted-foreground">{c.description}</p>}
              {c.levels.map((l) => (
                <label key={l.id} className="flex min-h-11 items-center gap-3 text-sm sm:min-h-9">
                  <input
                    type="radio"
                    className="h-5 w-5 shrink-0"
                    name={`${q.position}-${c.id}`}
                    checked={chosen[c.id] === l.id}
                    onChange={() => setChosen((x) => ({ ...x, [c.id]: l.id }))}
                  />
                  <span>
                    {l.title} ({l.points} {l.points === 1 ? 'point' : 'points'})
                    {l.description ? `: ${l.description}` : ''}
                  </span>
                </label>
              ))}
            </fieldset>
          ))
        ) : (
          <label className="block max-w-40 space-y-1 text-sm font-medium">
            Points (0 to {q.points})
            <input
              inputMode="decimal"
              value={score}
              onChange={(e) => setScore(e.target.value)}
              className="block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm"
            />
          </label>
        )}
        <label className="block space-y-1 text-sm font-medium">
          Feedback (the learner sees it with the result)
          <textarea
            rows={3}
            maxLength={5000}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            className="block w-full rounded-md border border-input bg-surface p-2 text-base font-normal sm:text-sm"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" loading={save.isPending} disabled={!ready}>
            {q.state === 'graded' ? 'Update the grade' : 'Save the grade'}
          </Button>
          {byRubric && !ready && (
            <p className="text-sm text-muted-foreground">Choose a level for every criterion.</p>
          )}
        </div>
      </form>
    </section>
  );
}
