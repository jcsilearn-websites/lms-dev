import type { RubricDetail, RubricInput } from '@lms/backend/contracts';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';

// The fields of a rubric: criteria x levels x points, each with an optional description (a "descriptor"). Used by the rubrics page and by the
// question editor. No <form> here: the caller owns saving.

interface Level {
  id?: string;
  title: string;
  description: string;
  points: string;
}
interface Criterion {
  id?: string;
  title: string;
  description: string;
  levels: Level[];
}
export interface RubricDraft {
  title: string;
  criteria: Criterion[];
}

const blankLevels = (): Level[] => [
  { title: 'Not met', description: '', points: '0' },
  { title: 'Met', description: '', points: '5' },
];
export const blankRubric = (): RubricDraft => ({
  title: '',
  criteria: [{ title: '', description: '', levels: blankLevels() }],
});
export const fromDetail = (r: RubricDetail): RubricDraft => ({
  title: r.title,
  criteria: r.criteria.map((c) => ({
    id: c.id,
    title: c.title,
    description: c.description,
    levels: c.levels.map((l) => ({
      id: l.id,
      title: l.title,
      description: l.description,
      points: String(l.points),
    })),
  })),
});
export const toRubricInput = (d: RubricDraft): RubricInput => ({
  title: d.title.trim(),
  criteria: d.criteria.map((c) => ({
    ...(c.id ? { id: c.id } : {}),
    title: c.title.trim(),
    ...(c.description.trim() ? { description: c.description.trim() } : {}),
    levels: c.levels.map((l) => ({
      ...(l.id ? { id: l.id } : {}),
      title: l.title.trim(),
      ...(l.description.trim() ? { description: l.description.trim() } : {}),
      points: Number(l.points) || 0,
    })),
  })),
});
/** the maximum: the best level of every criterion */
export const maxOf = (d: RubricDraft): number =>
  d.criteria.reduce(
    (sum, c) => sum + Math.max(0, ...c.levels.map((l) => Number(l.points) || 0)),
    0,
  );
export const rubricComplete = (d: RubricDraft): boolean =>
  d.title.trim() !== '' &&
  d.criteria.every(
    (c) =>
      c.title.trim() !== '' && c.levels.length >= 2 && c.levels.every((l) => l.title.trim() !== ''),
  ) &&
  maxOf(d) > 0;

export function RubricFields({
  value: d,
  onChange,
}: {
  value: RubricDraft;
  onChange: (next: RubricDraft) => void;
}) {
  const setCrit = (i: number, fn: (c: Criterion) => Criterion) =>
    onChange({ ...d, criteria: d.criteria.map((c, j) => (j === i ? fn(c) : c)) });
  const setLevel = (i: number, j: number, patch: Partial<Level>) =>
    setCrit(i, (c) => ({
      ...c,
      levels: c.levels.map((l, k) => (k === j ? { ...l, ...patch } : l)),
    }));
  return (
    <>
      <Field
        label="Name"
        value={d.title}
        maxLength={200}
        onChange={(e) => onChange({ ...d, title: e.target.value })}
      />
      {d.criteria.map((c, i) => (
        <fieldset
          key={c.id ?? `new-${i}`}
          className="space-y-2 rounded-md border border-border p-3"
        >
          <legend className="px-1 text-sm font-semibold">Criterion {i + 1}</legend>
          <Field
            label={`Criterion ${i + 1} name`}
            value={c.title}
            maxLength={150}
            onChange={(e) => setCrit(i, (x) => ({ ...x, title: e.target.value }))}
          />
          <Field
            label={`What criterion ${i + 1} looks for (optional)`}
            value={c.description}
            maxLength={500}
            onChange={(e) => setCrit(i, (x) => ({ ...x, description: e.target.value }))}
          />
          {c.levels.map((l, j) => (
            <div key={l.id ?? `new-${j}`} className="space-y-1">
              <div className="grid grid-cols-[1fr_6rem] items-end gap-2">
                <Field
                  label={`Criterion ${i + 1} level ${j + 1}`}
                  value={l.title}
                  maxLength={100}
                  onChange={(e) => setLevel(i, j, { title: e.target.value })}
                />
                <Field
                  label={`Points of criterion ${i + 1} level ${j + 1}`}
                  inputMode="decimal"
                  value={l.points}
                  onChange={(e) => setLevel(i, j, { points: e.target.value })}
                />
              </div>
              <Field
                label={`Description of criterion ${i + 1} level ${j + 1} (optional)`}
                value={l.description}
                maxLength={500}
                onChange={(e) => setLevel(i, j, { description: e.target.value })}
              />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={c.levels.length >= 8}
              onClick={() =>
                setCrit(i, (x) => ({
                  ...x,
                  levels: [...x.levels, { title: '', description: '', points: '0' }],
                }))
              }
            >
              Add a level to criterion {i + 1}
            </Button>
            <Button
              variant="secondary"
              disabled={c.levels.length <= 2}
              onClick={() => setCrit(i, (x) => ({ ...x, levels: x.levels.slice(0, -1) }))}
            >
              Remove the last level
            </Button>
            <Button
              variant="secondary"
              disabled={d.criteria.length <= 1}
              onClick={() => onChange({ ...d, criteria: d.criteria.filter((_, j) => j !== i) })}
            >
              Remove criterion {i + 1}
            </Button>
          </div>
        </fieldset>
      ))}
      <Button
        variant="secondary"
        disabled={d.criteria.length >= 20}
        onClick={() =>
          onChange({
            ...d,
            criteria: [...d.criteria, { title: '', description: '', levels: blankLevels() }],
          })
        }
      >
        Add a criterion
      </Button>
      <p className="text-sm" data-testid="rubric-max">
        Maximum: <strong>{maxOf(d)}</strong> points (the best level of every criterion)
      </p>
    </>
  );
}
