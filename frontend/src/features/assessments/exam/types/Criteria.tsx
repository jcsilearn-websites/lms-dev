import type { AttemptQuestion } from '@lms/backend/contracts';

/** What a written or spoken answer is judged by, as far as the question tells the learner. */
export function Criteria({
  criteria,
  chosen,
}: {
  criteria: NonNullable<AttemptQuestion['criteria']>;
  /** on a graded result: criterion id -> the level the grader chose */
  chosen?: Record<string, { levelId: string; points: number }> | null | undefined;
}) {
  return (
    <details className="rounded-md border border-border p-3 text-sm" open={Boolean(chosen)}>
      <summary className="min-h-11 cursor-pointer py-2 font-medium sm:min-h-9">
        How this is marked
      </summary>
      <ul className="space-y-3">
        {criteria.map((c) => (
          <li key={c.id}>
            <p className="font-medium">{c.title}</p>
            {c.description && <p className="text-muted-foreground">{c.description}</p>}
            <ul className="mt-1 list-disc pl-5">
              {c.levels.map((l) => (
                <li key={l.id} className={chosen?.[c.id]?.levelId === l.id ? 'font-semibold' : ''}>
                  {l.title} ({l.points} {l.points === 1 ? 'point' : 'points'})
                  {l.description ? `: ${l.description}` : ''}
                  {chosen?.[c.id]?.levelId === l.id ? ' · your level' : ''}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </details>
  );
}
