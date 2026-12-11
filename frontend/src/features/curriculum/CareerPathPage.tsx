import type { CareerPath, PathStep } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Icon } from '../../shared/ui/icon';
import { ArrowRightIcon, CheckCircleIcon } from '../../shared/ui/icons';
import { PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { curriculumKeys, getCareerPath } from './curriculum.api';

type Level = CareerPath['domains'][number]['levels'][number];

const KIND = {
  lesson: 'Lesson',
  quiz: 'Quiz',
  exit: 'Level exit exam',
  assignment: 'Assignment',
  final: 'Final assessment',
} as const;

const linkClass = 'inline-flex min-h-11 items-center gap-2 underline underline-offset-2 sm:min-h-8';

function Step({ step, offeringId }: { step: PathStep; offeringId: string | null }) {
  const body = (
    <>
      <span className="text-muted-foreground">{KIND[step.kind]}:</span> {step.title}
    </>
  );
  return (
    <li className="flex items-center gap-2">
      <span className="inline-flex w-5 shrink-0 justify-center">
        {step.done ? (
          <>
            <Icon icon={CheckCircleIcon} size="sm" className="text-success" />
            <span className="sr-only">Done</span>
          </>
        ) : (
          <>
            <span aria-hidden="true" className="size-2 rounded-full border border-border" />
            <span className="sr-only">Not done</span>
          </>
        )}
      </span>
      {offeringId ? (
        <Link
          to={'/offerings/$id/items/$itemId' as '/'}
          params={{ id: offeringId, itemId: step.itemId } as never}
          className={linkClass}
        >
          <span>{body}</span>
        </Link>
      ) : (
        <span className="py-1.5">{body}</span>
      )}
    </li>
  );
}

function LevelCard({ level }: { level: Level }) {
  const exam =
    level.examPercent === null
      ? 'Exit exam not taken'
      : `Exit exam ${Math.round(level.examPercent)}%${level.examPassed ? ', passed' : ', not yet passed'}`;
  return (
    <div className="card space-y-3 p-4">
      <h3 className="text-base font-semibold">{level.title}</h3>
      <p className="text-sm text-muted-foreground">
        {level.done} of {level.total} steps done · about {level.hours} hours · {exam}
      </p>
      <progress
        value={level.done}
        max={Math.max(1, level.total)}
        aria-label={`${level.title}: ${level.done} of ${level.total} steps done`}
        className="h-2 w-full"
      />
      {level.offeringId === null && (
        <p className="text-sm text-muted-foreground">You are not enrolled in this level yet.</p>
      )}
      <details>
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">
          Modules and assessments
        </summary>
        <div className="space-y-4 pt-2 text-sm">
          {level.modules.map((m) => (
            <div key={m.title}>
              <h4 className="font-semibold">{m.title}</h4>
              <ul>
                {m.steps.map((s) => (
                  <Step key={s.itemId} step={s} offeringId={level.offeringId} />
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h4 className="font-semibold">Level assessment</h4>
            <ul>
              {level.assessment.map((s) => (
                <Step key={s.itemId} step={s} offeringId={level.offeringId} />
              ))}
            </ul>
          </div>
        </div>
      </details>
      {level.labs.length > 0 && (
        <p className="text-sm">
          <span className="text-muted-foreground">Practise: </span>
          {level.labs.map((l) => (
            <Link key={l.path} to={l.path as '/'} className={`${linkClass} mr-3`}>
              {l.label}
            </Link>
          ))}
        </p>
      )}
    </div>
  );
}

/** The learner's way through the professional track: what is done, and the one thing to do next. Their own data only. */
export function CareerPathPage() {
  const q = useQuery({
    queryKey: curriculumKeys.path,
    queryFn: ({ signal }) => getCareerPath(signal),
  });
  if (q.isPending) return <ListSkeleton rows={6} label="Loading your career path" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { installed, title, next, domains, capstone } = q.data;
  if (!installed)
    return (
      <div className="space-y-5">
        <PageHeader title="My career path" />
        <EmptyState
          title="No career track yet"
          description="Your college has not set up the professional track."
        />
      </div>
    );
  return (
    <div className="space-y-6">
      <PageHeader title="My career path" description={title} />
      {next && (
        <section aria-label="Next step" className="card space-y-1 border-l-4 border-l-accent p-4">
          <h2 className="text-base font-semibold">Next step</h2>
          <p className="text-sm text-muted-foreground">
            {next.domain}, {next.level} · {KIND[next.step.kind]}
          </p>
          <Link
            to={'/offerings/$id/items/$itemId' as '/'}
            params={{ id: next.offeringId, itemId: next.step.itemId } as never}
            className={`${linkClass} font-semibold`}
          >
            {next.step.title}
            <Icon icon={ArrowRightIcon} size="sm" />
          </Link>
        </section>
      )}
      {domains.map((d) => (
        <section key={d.key} aria-label={d.title} className="space-y-3">
          <h2 className="text-lg font-semibold">{d.title}</h2>
          <div className="grid gap-3 lg:grid-cols-3">
            {d.levels.map((l) => (
              <LevelCard key={l.key} level={l} />
            ))}
          </div>
        </section>
      ))}
      {capstone && (
        <section aria-label="Capstone and final assessment" className="card space-y-2 p-4">
          <h2 className="text-lg font-semibold">Capstone and final assessment</h2>
          {capstone.offeringId === null && (
            <p className="text-sm text-muted-foreground">
              You are not enrolled in this course yet.
            </p>
          )}
          <ul className="text-sm">
            {capstone.steps.map((s) => (
              <Step key={s.itemId} step={s} offeringId={capstone.offeringId} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
