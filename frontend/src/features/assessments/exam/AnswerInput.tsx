import type { AttemptDto } from '@lms/backend/contracts';
import { lazy, Suspense, useState } from 'react';
import { RichTextView } from '../../../shared/richtext/RichTextView';
import { ListSkeleton } from '../../../shared/ui/states';
import type { QuestionState } from './answerQueue';
import { parseNumber, wordCount } from './examState';
import { Criteria } from './types/Criteria';

// How a learner answers ONE question, by its type. The exam screen uses it, and so does the preview of the question editor:
// what an author sees there is what a learner gets, because it is the same component.

type Question = AttemptDto['questions'][number];

// chosen by the paper; fetched when it opens, so that losing the connection later does not take an input away
export const loadParts = () => import('./types/PartInputs');
export const loadSpeaking = () => import('./types/SpeakingInput');
const PartInputs = lazy(loadParts);
const SpeakingInput = lazy(loadSpeaking);
export const PART_TYPES = new Set(['matching', 'ordering', 'fill_blank', 'listening']);

export function AnswerInput(props: {
  question: Question;
  answer: QuestionState['answer'];
  onChange: (a: QuestionState['answer']) => void;
  offeringId: string;
  attemptId: string;
  /** the editor's preview: nothing is fetched for an attempt and nothing can be recorded */
  preview?: { audioUrl: string | null } | undefined;
}) {
  const { question: q, answer, onChange } = props;
  if (PART_TYPES.has(q.type) || q.type === 'speaking') {
    return (
      <Suspense fallback={<ListSkeleton rows={2} label="Loading the question" />}>
        {q.type === 'speaking' ? (
          <div className="space-y-3">
            {q.criteria && <Criteria criteria={q.criteria} />}
            <SpeakingInput {...props} />
          </div>
        ) : (
          <PartInputs {...props} />
        )}
      </Suspense>
    );
  }
  const chosen = new Set(answer?.o ?? []);
  if (q.type === 'single_choice' || q.type === 'true_false' || q.type === 'multiple_choice') {
    const multi = q.type === 'multiple_choice';
    return (
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">
          {multi ? 'Choose all that apply' : 'Choose one'}
        </legend>
        {q.options.map((o, n) => (
          <label
            key={o.id}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-input p-3 has-[:checked]:border-primary has-[:checked]:bg-muted"
          >
            <input
              type={multi ? 'checkbox' : 'radio'}
              name={`q-${q.position}`}
              checked={chosen.has(o.id)}
              onChange={(e) => {
                const next = multi ? new Set(chosen) : new Set<string>();
                if (e.target.checked) next.add(o.id);
                else next.delete(o.id);
                onChange(next.size === 0 ? null : { o: [...next] });
              }}
              // an option with no text yet (the editor's preview of a new question) still needs a name
              aria-label={
                /"text":"[^"]/.test(JSON.stringify(o.text))
                  ? undefined
                  : `Option ${n + 1}, no text yet`
              }
              className="mt-1 size-5"
            />
            <span className="min-w-0">
              <RichTextView doc={o.text} />
            </span>
          </label>
        ))}
      </fieldset>
    );
  }
  if (q.type === 'numeric') return <NumericInput answer={answer} onChange={onChange} />;
  if (q.type === 'short_answer') {
    return (
      <label className="block space-y-1 text-sm font-medium">
        Your answer
        <input
          type="text"
          defaultValue={answer?.t ?? ''}
          maxLength={500}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value.trim() === '' ? null : { t: e.target.value })}
          className="block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:min-h-9 sm:text-sm"
        />
      </label>
    );
  }
  return (
    <div className="space-y-3">
      {q.criteria && <Criteria criteria={q.criteria} />}
      <EssayInput maxWords={q.maxWords} answer={answer} onChange={onChange} />
    </div>
  );
}

function NumericInput({
  answer,
  onChange,
}: {
  answer: QuestionState['answer'];
  onChange: (a: QuestionState['answer']) => void;
}) {
  const [text, setText] = useState(answer?.n !== undefined ? String(answer.n) : '');
  const bad = text.trim() !== '' && parseNumber(text) === null;
  return (
    <div className="space-y-1">
      <label className="block text-sm font-medium" htmlFor="numeric-answer">
        Your answer (a number)
      </label>
      <input
        id="numeric-answer"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? 'numeric-error' : undefined}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseNumber(e.target.value);
          if (e.target.value.trim() === '') onChange(null);
          else if (n !== null) onChange({ n });
        }}
        className="block min-h-11 w-full max-w-xs rounded-md border border-input bg-surface px-3 text-base aria-[invalid=true]:border-danger sm:min-h-9 sm:text-sm"
      />
      {bad && (
        <p id="numeric-error" role="alert" className="text-xs text-danger">
          Enter a number such as 12 or 3.5.
        </p>
      )}
    </div>
  );
}

function EssayInput({
  maxWords,
  answer,
  onChange,
}: {
  maxWords: number | null;
  answer: QuestionState['answer'];
  onChange: (a: QuestionState['answer']) => void;
}) {
  const [text, setText] = useState(answer?.t ?? '');
  const words = wordCount(text);
  return (
    <div className="space-y-1">
      <label className="block text-sm font-medium" htmlFor="essay-answer">
        Your answer
      </label>
      <textarea
        id="essay-answer"
        rows={10}
        maxLength={20000}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.trim() === '' ? null : { t: e.target.value });
        }}
        className="block w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm"
      />
      <p className="text-xs text-muted-foreground">
        {words} {words === 1 ? 'word' : 'words'}
        {maxWords ? ` · about ${maxWords} expected` : ''}
      </p>
    </div>
  );
}
