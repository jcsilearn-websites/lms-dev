import type { AttemptQuestion } from '@lms/backend/contracts';
import { useState } from 'react';
import { RichTextView } from '../../../../shared/richtext/RichTextView';
import { Button } from '../../../../shared/ui/button';
import { AnswerInput } from '../../exam/AnswerInput';
import type { QuestionState } from '../../exam/answerQueue';

// The question as a learner sees it, drawn by the exam's OWN components. It can be tried; nothing is saved, fetched for an attempt or
// recorded.

export function Preview({
  question,
  audioUrl,
  images,
}: {
  question: AttemptQuestion;
  audioUrl: string | null;
  /** how a picture is shown here (the author has no attempt to fetch it through) */
  images: React.ReactNode;
}) {
  const [answer, setAnswer] = useState<QuestionState['answer']>(null);
  const [round, setRound] = useState(0);
  return (
    <section
      aria-label="Preview: what the learner sees"
      className="space-y-3 rounded-md border border-dashed border-border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-muted-foreground">
          Preview: what the learner sees
        </h3>
        <Button
          variant="ghost"
          onClick={() => {
            setAnswer(null);
            setRound(round + 1);
          }}
        >
          Clear what I tried
        </Button>
      </div>
      <RichTextView doc={question.stem} />
      {images}
      <AnswerInput
        key={`${question.type}-${round}`}
        question={question}
        answer={answer}
        onChange={setAnswer}
        offeringId=""
        attemptId="preview"
        preview={{ audioUrl }}
      />
      {(question.type === 'matching' || question.type === 'ordering') && (
        <p className="text-xs text-muted-foreground">
          Each learner gets the choices in a mixed order.
        </p>
      )}
    </section>
  );
}
