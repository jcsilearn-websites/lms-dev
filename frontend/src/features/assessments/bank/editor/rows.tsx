import type { ReactNode } from 'react';
import { Button } from '../../../../shared/ui/button';
import { INPUT_CLASS } from '../../../../shared/ui/field';
import { MAX_OPTIONS, newOption, type OptionRow } from './model';

// The small pieces the part editors share. Everything is a button or a field: nothing depends on dragging.

export const patchAt = <T,>(list: T[], i: number, patch: Partial<T>): T[] =>
  list.map((x, j) => (j === i ? { ...x, ...patch } : x));
export const removeAt = <T,>(list: T[], i: number): T[] => list.filter((_, j) => j !== i);
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved as T);
  return next;
}

export function Text({
  label,
  value,
  onChange,
  maxLength = 500,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
}) {
  return (
    <input
      aria-label={label}
      value={value}
      maxLength={maxLength}
      onChange={(e) => onChange(e.target.value)}
      className={`${INPUT_CLASS} min-w-0 flex-1`}
    />
  );
}

export function Lines({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
}) {
  return (
    <label className="block space-y-1 text-sm font-medium">
      {label}
      <textarea
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="block w-full rounded-md border border-input bg-surface p-2 text-base sm:text-sm"
      />
      {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
      <input
        type="checkbox"
        className="size-5 shrink-0"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

export function Remove({
  what,
  disabled = false,
  onClick,
}: {
  what: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      className="min-h-11 min-w-11"
      aria-label={`Remove ${what}`}
      disabled={disabled}
      onClick={onClick}
    >
      ✕
    </Button>
  );
}

/** Options with a mark for the right one(s). `where` names them for screen readers ("Option 2 of part 1"). */
export function Options({
  value,
  onChange,
  one,
  where = '',
  name,
}: {
  value: OptionRow[];
  onChange: (next: OptionRow[]) => void;
  /** exactly one right answer (radio buttons) */
  one: boolean;
  where?: string;
  name: string;
}) {
  return (
    <>
      {value.map((o, i) => (
        <div key={o.k} className="flex items-center gap-2">
          <input
            type={one ? 'radio' : 'checkbox'}
            name={name}
            aria-label={`Option ${i + 1}${where} is correct`}
            checked={o.correct}
            className="size-5 shrink-0"
            onChange={(e) =>
              onChange(
                one
                  ? value.map((x, j) => ({ ...x, correct: j === i }))
                  : patchAt(value, i, { correct: e.target.checked }),
              )
            }
          />
          <Text
            label={`Option ${i + 1}${where} text`}
            value={o.text}
            onChange={(text) => onChange(patchAt(value, i, { text }))}
          />
          <Remove
            what={`option ${i + 1}${where}`}
            disabled={value.length <= 2}
            onClick={() => onChange(removeAt(value, i))}
          />
        </div>
      ))}
      {value.length < MAX_OPTIONS && (
        <Button variant="secondary" onClick={() => onChange([...value, newOption()])}>
          Add an option{where}
        </Button>
      )}
    </>
  );
}
