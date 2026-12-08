import type { ResultDto } from '@lms/backend/contracts';
import { useSyncExternalStore } from 'react';
import { RichTextView } from '../../shared/richtext/RichTextView';
import { AudioPrompt } from './exam/types/AudioPrompt';
import { Criteria } from './exam/types/Criteria';
import { recordingUploads } from './exam/types/recordingUploads';
import { SavedRecording } from './exam/types/SpeakingInput';
import { plainText } from './exam/types/words';

// The newer question types on a result: what the learner answered, the right answer only when the server sent the key.

type ResultQuestion = ResultDto['questions'][number];
type Key = {
  pairs?: Record<string, string>;
  order?: string[];
  blanks?: Record<string, string[]>;
  items?: Record<string, { correct?: string[]; accepted?: string[] }>;
};

export const HAS_OWN_ANSWER = new Set([
  'matching',
  'ordering',
  'fill_blank',
  'listening',
  'speaking',
]);

const NONE = 'No answer';

export function ResultParts({
  offeringId,
  attemptId,
  q,
}: {
  offeringId: string;
  attemptId: string;
  q: ResultQuestion;
}) {
  const key = q.key as Key | undefined;
  const optionText = (id: string | undefined, list = q.options) =>
    plainText(list.find((o) => o.id === id)?.text) || NONE;
  return (
    <div className="mt-3 space-y-3 text-sm">
      {q.type === 'matching' && (
        <ul className="space-y-2">
          {q.options.map((o) => (
            <li key={o.id} className="rounded-md border border-border p-2">
              <RichTextView doc={o.text} />
              <p>Your match: {optionText(q.answer?.m?.[o.id], q.targets ?? [])}</p>
              {key?.pairs && <p>Correct match: {optionText(key.pairs[o.id], q.targets ?? [])}</p>}
            </li>
          ))}
        </ul>
      )}
      {q.type === 'ordering' && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <Ordered title="Your order" ids={q.answer?.s ?? []} text={optionText} />
          {key?.order && <Ordered title="Correct order" ids={key.order} text={optionText} />}
        </div>
      )}
      {q.type === 'fill_blank' && (
        <ul className="space-y-2">
          {(q.blanks ?? []).map((b, n) => (
            <li key={b.id}>
              <strong>{b.label || `Blank ${n + 1}`}:</strong> {q.answer?.b?.[b.id] ?? NONE}
              {key?.blanks?.[b.id] ? ` (accepted: ${key.blanks[b.id]?.join(', ')})` : ''}
            </li>
          ))}
        </ul>
      )}
      {q.type === 'listening' && (
        <>
          {q.audio && (
            <AudioPrompt
              offeringId={offeringId}
              attemptId={attemptId}
              fileId={q.audio.fileId}
              transcript={q.transcript}
            />
          )}
          <ol className="space-y-2">
            {(q.items ?? []).map((item) => {
              const given = q.answer?.i?.[item.id];
              const right = key?.items?.[item.id];
              const names = (ids: string[]) =>
                ids.map((x) => optionText(x, item.options ?? [])).join(', ');
              return (
                <li key={item.id} className="rounded-md border border-border p-2">
                  <RichTextView doc={item.prompt} />
                  <p>
                    Your answer:{' '}
                    {item.kind === 'choice'
                      ? names(given?.o ?? []) || NONE
                      : (given?.t ?? '') || NONE}
                  </p>
                  {right && (
                    <p>
                      Correct answer:{' '}
                      {right.correct ? names(right.correct) : (right.accepted ?? []).join(', ')}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {q.type === 'speaking' &&
        (q.answer?.r ? (
          <SavedRecording offeringId={offeringId} recordingId={q.answer.r} />
        ) : (
          <p className="text-muted-foreground">No recording was saved for this question.</p>
        ))}
      {q.criteria && <Criteria criteria={q.criteria} chosen={q.rubric} />}
    </div>
  );
}

function Ordered({
  title,
  ids,
  text,
}: {
  title: string;
  ids: string[];
  text: (id: string) => string;
}) {
  return (
    <div className="min-w-0 flex-1">
      <p className="font-medium">{title}</p>
      {ids.length === 0 ? (
        <p>{NONE}</p>
      ) : (
        <ol className="list-decimal pl-5">
          {ids.map((id) => (
            <li key={id}>{text(id)}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Recordings of this attempt whose upload was still running when the exam screen closed: how each ended, said plainly. */
export function RecordingNotices({ attemptId }: { attemptId: string }) {
  useSyncExternalStore(recordingUploads.subscribe, recordingUploads.version);
  const entries = recordingUploads.forAttempt(attemptId);
  if (entries.length === 0) return null;
  return (
    <ul aria-label="Your recordings" className="space-y-2">
      {entries.map((e) => (
        <li key={e.take.position} className="rounded-md border border-border p-3 text-sm">
          {/* the live region is inside the item: a role on the <li> itself would take it out of the list */}
          <p role={e.state.phase === 'failed' ? 'alert' : 'status'}>
            Question {e.take.position}:{' '}
            {e.state.phase === 'saved'
              ? 'your recording is saved.'
              : e.state.phase === 'failed'
                ? e.state.message
                : 'your recording is still uploading. Keep this page open.'}
          </p>
        </li>
      ))}
    </ul>
  );
}
