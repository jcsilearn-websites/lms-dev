import type { Answer, AttemptQuestion } from '@lms/backend/contracts';
import { useState } from 'react';
import { RichTextView } from '../../../../shared/richtext/RichTextView';
import { Button } from '../../../../shared/ui/button';
import { Select } from '../../../../shared/ui/select';
import { AudioPrompt } from './AudioPrompt';
import { letter, plainText } from './words';

// Matching, ordering, fill-in and listening. Everything works with the keyboard and with a finger: no dragging anywhere.

interface Props {
  question: AttemptQuestion;
  answer: Answer | null;
  onChange: (a: Answer | null) => void;
  offeringId: string;
  attemptId: string;
  preview?: { audioUrl: string | null } | undefined;
}

const INPUT =
  'block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:min-h-9 sm:text-sm';

export default function PartInputs(props: Props) {
  const { type } = props.question;
  if (type === 'matching') return <Matching {...props} />;
  if (type === 'ordering') return <Ordering {...props} />;
  if (type === 'fill_blank') return <FillBlank {...props} />;
  return <Listening {...props} />;
}

function Matching({ question: q, answer, onChange }: Props) {
  const targets = q.targets ?? [];
  const pick = (leftId: string, targetId: string) => {
    const m = { ...(answer?.m ?? {}) };
    if (targetId) m[leftId] = targetId;
    else delete m[leftId];
    onChange(Object.keys(m).length === 0 ? null : { m });
  };
  return (
    <div className="space-y-4">
      <div className="rounded-md border border-border p-3">
        <p className="mb-1 text-sm font-medium">Choices</p>
        <ul className="space-y-1">
          {targets.map((t, i) => (
            <li key={t.id} className="flex gap-2 text-sm">
              <span className="font-semibold">{letter(i)}.</span>
              <div className="min-w-0">
                <RichTextView doc={t.text} />
              </div>
            </li>
          ))}
        </ul>
      </div>
      <ol className="space-y-3">
        {q.options.map((o, n) => (
          <li key={o.id} className="space-y-1 rounded-md border border-input p-3">
            <RichTextView doc={o.text} />
            <Select
              label={`Match for item ${n + 1}: ${plainText(o.text)}`}
              hideLabel
              value={answer?.m?.[o.id] ?? ''}
              onChange={(e) => pick(o.id, e.target.value)}
            >
              <option value="">Choose a match</option>
              {targets.map((t, i) => (
                <option key={t.id} value={t.id}>
                  {letter(i)}. {plainText(t.text)}
                </option>
              ))}
            </Select>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Ordering({ question: q, answer, onChange }: Props) {
  const byId = new Map(q.options.map((o) => [o.id, o]));
  const saved = (answer?.s ?? []).filter((id) => byId.has(id));
  const order = saved.length === q.options.length ? saved : q.options.map((o) => o.id);
  const [said, setSaid] = useState('');
  const move = (from: number, to: number) => {
    const next = [...order];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id as string);
    setSaid(`Moved to position ${to + 1} of ${next.length}`);
    onChange({ s: next });
  };
  return (
    <div className="space-y-3">
      <p className="text-sm">Put these in order, first at the top.</p>
      <ol className="space-y-2">
        {order.map((id, i) => {
          const text = byId.get(id)?.text;
          const name = plainText(text);
          return (
            <li key={id} className="flex items-center gap-2 rounded-md border border-input p-2">
              <span className="w-6 shrink-0 text-center text-sm font-semibold">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <RichTextView doc={text} />
              </div>
              <Button
                variant="secondary"
                className="min-h-11 min-w-11"
                aria-label={`Move up: ${name}`}
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
              >
                ↑
              </Button>
              <Button
                variant="secondary"
                className="min-h-11 min-w-11"
                aria-label={`Move down: ${name}`}
                disabled={i === order.length - 1}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </Button>
            </li>
          );
        })}
      </ol>
      {!answer?.s && (
        <Button variant="secondary" onClick={() => onChange({ s: order })}>
          Keep this order as my answer
        </Button>
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

function FillBlank({ question: q, answer, onChange }: Props) {
  const set = (id: string, value: string) => {
    const b = { ...(answer?.b ?? {}) };
    if (value.trim() === '') delete b[id];
    else b[id] = value;
    onChange(Object.keys(b).length === 0 ? null : { b });
  };
  return (
    <div className="space-y-3">
      {(q.blanks ?? []).map((blank, n) => (
        <label key={blank.id} className="block space-y-1 text-sm font-medium">
          {blank.label || `Blank ${n + 1}`}
          <input
            type="text"
            defaultValue={answer?.b?.[blank.id] ?? ''}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => set(blank.id, e.target.value)}
            className={INPUT}
          />
        </label>
      ))}
    </div>
  );
}

function Listening({ question: q, answer, onChange, offeringId, attemptId, preview }: Props) {
  const set = (itemId: string, value: { o?: string[]; t?: string }) => {
    const i = { ...(answer?.i ?? {}) };
    if ((value.o?.length ?? 0) === 0 && (value.t ?? '').trim() === '') delete i[itemId];
    else i[itemId] = value;
    onChange(Object.keys(i).length === 0 ? null : { i });
  };
  return (
    <div className="space-y-4">
      {q.audio && (
        <AudioPrompt
          offeringId={offeringId}
          attemptId={attemptId}
          fileId={q.audio.fileId}
          url={preview?.audioUrl}
          position={q.position}
          maxPlays={q.maxPlays}
          playsUsed={q.playsUsed}
          transcript={q.transcript}
        />
      )}
      <ol className="space-y-4">
        {(q.items ?? []).map((item, n) => {
          const given = answer?.i?.[item.id];
          return (
            <li key={item.id} className="space-y-2 rounded-md border border-border p-3">
              <p className="text-sm font-semibold text-muted-foreground">Part {n + 1}</p>
              <RichTextView doc={item.prompt} />
              {item.kind === 'choice' ? (
                <fieldset className="space-y-2">
                  <legend className="mb-1 text-sm font-medium">Choose all that apply</legend>
                  {(item.options ?? []).map((o) => {
                    const chosen = new Set(given?.o ?? []);
                    return (
                      <label
                        key={o.id}
                        className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-input p-3 has-[:checked]:border-primary has-[:checked]:bg-muted"
                      >
                        <input
                          type="checkbox"
                          className="mt-1 size-5"
                          checked={chosen.has(o.id)}
                          onChange={(e) => {
                            if (e.target.checked) chosen.add(o.id);
                            else chosen.delete(o.id);
                            set(item.id, { o: [...chosen] });
                          }}
                        />
                        <span className="min-w-0">
                          <RichTextView doc={o.text} />
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              ) : (
                <label className="block space-y-1 text-sm font-medium">
                  Your answer to part {n + 1}
                  <input
                    type="text"
                    defaultValue={given?.t ?? ''}
                    maxLength={500}
                    autoComplete="off"
                    onChange={(e) => set(item.id, { t: e.target.value })}
                    className={INPUT}
                  />
                </label>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
