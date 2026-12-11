import type { CurriculumView } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../shared/ui/button';
import { PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { curriculumKeys, getCurriculumView } from './curriculum.api';

type Level = CurriculumView['domains'][number]['levels'][number];

const cell = 'border-b border-border px-3 py-2 align-top';

function mapping(po: Record<string, number>) {
  return Object.entries(po)
    .map(([id, strength]) => `${id} (${strength})`)
    .join(', ');
}

function LevelBlock({ level, minimum }: { level: Level; minimum: number }) {
  const hidden = `fewer than ${minimum}`;
  return (
    <div className="card space-y-3 p-4 print:break-inside-auto print:border-0 print:p-0">
      <h3 className="text-base font-semibold">
        {level.title} <span className="text-muted-foreground">({level.courseCode})</span>
      </h3>
      <p className="text-sm text-muted-foreground">
        About {level.hours} hours · {level.quizzes} module quizzes ({level.quizQuestions} questions)
        · exit exam of {level.examPaper} questions from a bank of {level.examBank}
      </p>
      <p className="text-sm">
        Learners enrolled: {level.learners ?? hidden} · took the exit exam:{' '}
        {level.attempted ?? hidden} · passed:{' '}
        {level.passPercent === null ? 'not shown' : `${Math.round(level.passPercent)}%`}
      </p>
      <section
        aria-label={`Course outcomes of ${level.courseCode} (scrolls sideways)`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard
        tabIndex={0}
        className="overflow-x-auto"
      >
        <table className="w-full min-w-xl text-left text-sm print:min-w-0">
          <caption className="sr-only">Course outcomes of {level.courseCode}</caption>
          <thead>
            <tr className="text-muted-foreground">
              <th scope="col" className={cell}>
                Outcome
              </th>
              <th scope="col" className={cell}>
                What the learner can do
              </th>
              <th scope="col" className={cell}>
                Bloom level
              </th>
              <th scope="col" className={cell}>
                Programme outcomes (strength 1-3)
              </th>
            </tr>
          </thead>
          <tbody>
            {level.outcomes.map((o) => (
              <tr key={o.id}>
                <th scope="row" className={`${cell} font-semibold`}>
                  {o.id}
                </th>
                <td className={cell}>{o.text}</td>
                <td className={cell}>{o.bloom}</td>
                <td className={cell}>{mapping(o.po)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {level.modules.map((m) => (
        <div key={m.title} className="text-sm print:break-inside-avoid">
          <h4 className="font-semibold">
            {m.title} <span className="text-muted-foreground">({m.hours} h)</span>
          </h4>
          <ul className="list-disc pl-5">
            {m.lessons.map((l) => (
              <li key={l.title}>
                {l.title}
                <span className="text-muted-foreground">: {l.topics.join('; ')}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The syllabus, the outcomes and their mapping, and how the exit exams are going: for a Board of Studies, and printable. */
export function CurriculumPage() {
  const q = useQuery({
    queryKey: curriculumKeys.manage,
    queryFn: ({ signal }) => getCurriculumView(signal),
  });
  if (q.isPending) return <ListSkeleton rows={6} label="Loading the curriculum" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const v = q.data;
  if (!v.installed)
    return (
      <div className="space-y-5">
        <PageHeader title="Curriculum" />
        <EmptyState
          title="No curriculum installed"
          description="The professional track has not been installed in this college."
        />
      </div>
    );
  return (
    <div className="space-y-6">
      <PageHeader
        title="Curriculum"
        description={v.title}
        actions={
          <Button variant="secondary" onClick={() => window.print()} className="print:hidden">
            Print or save as PDF
          </Button>
        }
      />
      <p className="text-sm text-muted-foreground">{v.outcomesStatus}</p>
      <section aria-label="Programme outcomes" className="card p-4 print:border-0 print:p-0">
        <h2 className="text-base font-semibold">Programme outcomes</h2>
        <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {v.programOutcomes.map((o) => (
            <li key={o.id}>
              <span className="font-semibold">{o.id}</span> {o.title}
            </li>
          ))}
        </ul>
      </section>
      {v.domains.map((d) => (
        <section key={d.key} aria-label={d.title} className="space-y-3">
          <h2 className="text-lg font-semibold print:break-before-page">{d.title}</h2>
          {d.levels.map((l) => (
            <LevelBlock key={l.key} level={l} minimum={v.minimum} />
          ))}
        </section>
      ))}
    </div>
  );
}
