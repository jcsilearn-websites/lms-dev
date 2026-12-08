import { Button } from '../../../../shared/ui/button';
import { type Form, MAX_PARTS, newBlank, newItem, newPair, newText } from './model';
import { Check, Lines, moveItem, Options, patchAt, Remove, removeAt, Text } from './rows';

// Matching, ordering, fill in the blanks and the questions asked about a listening prompt.

export interface EditorProps {
  form: Form;
  set: <K extends keyof Form>(k: K, v: Form[K]) => void;
}

export function MatchingEditor({ form: f, set }: EditorProps) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Pairs that belong together</legend>
      {f.pairs.map((p, i) => (
        <div key={p.k} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Text
            label={`Pair ${i + 1}: item`}
            value={p.left}
            onChange={(left) => set('pairs', patchAt(f.pairs, i, { left }))}
          />
          <Text
            label={`Pair ${i + 1}: its match`}
            value={p.right}
            onChange={(right) => set('pairs', patchAt(f.pairs, i, { right }))}
          />
          <Remove
            what={`pair ${i + 1}`}
            disabled={f.pairs.length <= 2}
            onClick={() => set('pairs', removeAt(f.pairs, i))}
          />
        </div>
      ))}
      {f.distractors.map((d, i) => (
        <div key={d.k} className="flex items-center gap-2">
          <Text
            label={`Extra choice ${i + 1}`}
            value={d.text}
            onChange={(text) => set('distractors', patchAt(f.distractors, i, { text }))}
          />
          <Remove
            what={`extra choice ${i + 1}`}
            onClick={() => set('distractors', removeAt(f.distractors, i))}
          />
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={f.pairs.length >= MAX_PARTS}
          onClick={() => set('pairs', [...f.pairs, newPair()])}
        >
          Add a pair
        </Button>
        <Button
          variant="secondary"
          disabled={f.distractors.length >= MAX_PARTS}
          onClick={() => set('distractors', [...f.distractors, newText()])}
        >
          Add a choice that matches nothing
        </Button>
      </div>
      <Check
        label="Partial credit for each pair that is right"
        checked={f.partialCredit}
        onChange={(v) => set('partialCredit', v)}
      />
    </fieldset>
  );
}

export function OrderingEditor({ form: f, set }: EditorProps) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">
        Steps in the correct order (learners see them mixed)
      </legend>
      {f.sequence.map((s, i) => (
        <div key={s.k} className="flex flex-wrap items-center gap-2">
          <span className="w-6 shrink-0 text-center text-sm font-semibold">{i + 1}</span>
          <Text
            label={`Step ${i + 1}`}
            value={s.text}
            onChange={(text) => set('sequence', patchAt(f.sequence, i, { text }))}
          />
          <Button
            variant="secondary"
            className="min-h-11 min-w-11"
            aria-label={`Move step ${i + 1} up`}
            disabled={i === 0}
            onClick={() => set('sequence', moveItem(f.sequence, i, i - 1))}
          >
            ↑
          </Button>
          <Button
            variant="secondary"
            className="min-h-11 min-w-11"
            aria-label={`Move step ${i + 1} down`}
            disabled={i === f.sequence.length - 1}
            onClick={() => set('sequence', moveItem(f.sequence, i, i + 1))}
          >
            ↓
          </Button>
          <Remove
            what={`step ${i + 1}`}
            disabled={f.sequence.length <= 2}
            onClick={() => set('sequence', removeAt(f.sequence, i))}
          />
        </div>
      ))}
      <Button
        variant="secondary"
        disabled={f.sequence.length >= MAX_PARTS}
        onClick={() => set('sequence', [...f.sequence, newText()])}
      >
        Add a step
      </Button>
      <Check
        label="Partial credit for each step in the right place"
        checked={f.partialCredit}
        onChange={(v) => set('partialCredit', v)}
      />
    </fieldset>
  );
}

/** How typed answers are compared (a setting of the question). */
function Comparison({ form: f, set }: EditorProps) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">When comparing what the learner types</legend>
      <Check
        label="Capital letters do not matter"
        checked={f.ignoreCase}
        onChange={(v) => set('ignoreCase', v)}
      />
      <Check
        label="Extra spaces do not matter"
        checked={f.collapseSpace}
        onChange={(v) => set('collapseSpace', v)}
      />
    </fieldset>
  );
}

export function BlanksEditor({ form: f, set }: EditorProps) {
  return (
    <div className="space-y-3">
      {f.blanks.map((b, i) => (
        <fieldset key={b.k} className="space-y-2 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-semibold">Blank {i + 1}</legend>
          <div className="flex items-center gap-2">
            <Text
              label={`Blank ${i + 1}: words shown with the gap`}
              value={b.label}
              maxLength={200}
              onChange={(label) => set('blanks', patchAt(f.blanks, i, { label }))}
            />
            <Remove
              what={`blank ${i + 1}`}
              disabled={f.blanks.length <= 1}
              onClick={() => set('blanks', removeAt(f.blanks, i))}
            />
          </div>
          <Lines
            label={`Accepted answers for blank ${i + 1}, one per line`}
            value={b.accepted}
            onChange={(accepted) => set('blanks', patchAt(f.blanks, i, { accepted }))}
          />
        </fieldset>
      ))}
      <Button
        variant="secondary"
        disabled={f.blanks.length >= MAX_PARTS}
        onClick={() => set('blanks', [...f.blanks, newBlank()])}
      >
        Add a blank
      </Button>
      <Comparison form={f} set={set} />
      <Check
        label="Partial credit for each blank that is right"
        checked={f.partialCredit}
        onChange={(v) => set('partialCredit', v)}
      />
    </div>
  );
}

export function ListeningItemsEditor({ form: f, set }: EditorProps) {
  return (
    <div className="space-y-3">
      {f.items.map((item, i) => (
        <fieldset key={item.k} className="space-y-2 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-semibold">Part {i + 1}</legend>
          <div className="flex flex-wrap items-center gap-2">
            <Text
              label={`What part ${i + 1} asks`}
              value={item.prompt}
              onChange={(prompt) => set('items', patchAt(f.items, i, { prompt }))}
            />
            <select
              aria-label={`How part ${i + 1} is answered`}
              value={item.kind}
              onChange={(e) =>
                set('items', patchAt(f.items, i, { kind: e.target.value as typeof item.kind }))
              }
              className="min-h-11 rounded-md border border-input bg-surface px-2 text-base sm:min-h-10 sm:text-sm"
            >
              <option value="choice">Choose from options</option>
              <option value="blank">Fill in a word</option>
              <option value="text">Short text</option>
            </select>
            <Remove
              what={`part ${i + 1}`}
              disabled={f.items.length <= 1}
              onClick={() => set('items', removeAt(f.items, i))}
            />
          </div>
          {item.kind === 'choice' ? (
            <Options
              name={`part-${item.k}`}
              where={` of part ${i + 1}`}
              one={false}
              value={item.options}
              onChange={(options) => set('items', patchAt(f.items, i, { options }))}
            />
          ) : (
            <Lines
              label={`Accepted answers for part ${i + 1}, one per line`}
              value={item.accepted}
              onChange={(accepted) => set('items', patchAt(f.items, i, { accepted }))}
            />
          )}
        </fieldset>
      ))}
      <Button
        variant="secondary"
        disabled={f.items.length >= MAX_PARTS}
        onClick={() => set('items', [...f.items, newItem()])}
      >
        Add a part
      </Button>
      <Comparison form={f} set={set} />
    </div>
  );
}
