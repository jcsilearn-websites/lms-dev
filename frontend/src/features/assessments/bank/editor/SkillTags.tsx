import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Button } from '../../../../shared/ui/button';
import { INPUT_CLASS } from '../../../../shared/ui/field';
import { ErrorState, ListSkeleton } from '../../../../shared/ui/states';
import { keys, questionTags, skills } from '../../../training/training.api';
import { rowKey } from './model';

// The skills of a question, with how much each counts (shown only to someone who may manage skills). They belong to the QUESTION, not to
// a version of it, and are saved after it.

export interface SkillWeight {
  /** stays with the row when another is removed */
  k: string;
  skillId: string;
  weight: string;
}

export const weightsComplete = (rows: SkillWeight[]) =>
  rows.every((r) => {
    const w = Number(r.weight);
    return r.skillId !== '' && Number.isInteger(w) && w >= 1 && w <= 100;
  }) && new Set(rows.map((r) => r.skillId)).size === rows.length;

export function SkillTags({
  questionId,
  value,
  onChange,
}: {
  questionId: string | undefined;
  /** null: not loaded yet (an existing question) */
  value: SkillWeight[] | null;
  onChange: (rows: SkillWeight[]) => void;
}) {
  const list = useQuery({
    // its own key: the skills page keeps pages under keys.skills
    queryKey: [...keys.skills, 'question-editor'],
    queryFn: ({ signal }) => skills(undefined, signal),
  });
  const current = useQuery({
    queryKey: [...keys.tags(questionId ?? ''), 'question-editor'],
    queryFn: ({ signal }) => questionTags(questionId as string, signal),
    enabled: !!questionId,
    // nothing kept after the dialog closes: a cached answer from before a save would be copied into the form
    gcTime: 0,
  });
  const loaded = current.data;
  useEffect(() => {
    if (value === null && loaded)
      onChange(
        loaded.tags.map((t) => ({ k: rowKey(), skillId: t.skillId, weight: String(t.weight) })),
      );
  }, [value, loaded, onChange]);

  if (list.isError || current.isError)
    return (
      <ErrorState
        title="Could not load the skills"
        error={list.error ?? current.error}
        onRetry={() => void Promise.all([list.refetch(), current.refetch()])}
      />
    );
  if (!list.data || value === null) return <ListSkeleton rows={1} label="Loading the skills" />;
  const options = list.data.items.filter((s) => !s.archived);
  const set = (i: number, patch: Partial<SkillWeight>) =>
    onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Skills this question measures</legend>
      {options.length === 0 && (
        <p className="text-sm text-muted-foreground">
          The college has no skills yet: add them under Training, Skills.
        </p>
      )}
      {value.map((row, i) => (
        <div key={row.k} className="flex flex-wrap items-center gap-2">
          <select
            aria-label={`Skill ${i + 1}`}
            value={row.skillId}
            onChange={(e) => set(i, { skillId: e.target.value })}
            className={`${INPUT_CLASS} min-w-0 flex-1`}
          >
            <option value="">Choose a skill</option>
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            aria-label={`Weight of skill ${i + 1} (1 to 100)`}
            inputMode="numeric"
            value={row.weight}
            onChange={(e) => set(i, { weight: e.target.value.replace(/\D/g, '') })}
            className={`${INPUT_CLASS} w-24`}
          />
          <Button
            variant="ghost"
            className="min-h-11 min-w-11"
            aria-label={`Remove skill ${i + 1}`}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            ✕
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        disabled={options.length === 0 || value.length >= 10}
        onClick={() => onChange([...value, { k: rowKey(), skillId: '', weight: '1' }])}
      >
        Add a skill
      </Button>
    </fieldset>
  );
}
