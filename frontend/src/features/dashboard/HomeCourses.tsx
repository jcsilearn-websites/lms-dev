import type { MyOfferingsProgress, OfferingDto } from '@lms/backend/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Icon } from '../../shared/ui/icon';
import { ArrowRightIcon, BooksIcon, FileTextIcon, PlayCircleIcon } from '../../shared/ui/icons';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states';
import { CourseCard } from '../courses/CourseCard';
import { ProgressBar } from '../progress/ProgressBar';

// "My courses" and "Continue where you left off": the same on the learner's Today page and on the other home pages.

type OfferingProgress = MyOfferingsProgress['offerings'][number];
export type Resume = MyOfferingsProgress['resume'];

function HomeCourseCard({
  o,
  progress,
  loading,
}: {
  o: OfferingDto;
  progress: OfferingProgress | undefined;
  loading: boolean;
}) {
  const learner = o.myParticipation === 'learner';
  const done =
    progress !== undefined && progress.totalRequired > 0 && (progress.percent ?? 0) >= 100;
  const started = progress !== undefined && (progress.percent ?? 0) > 0;
  return (
    <CourseCard o={o} action={!learner ? 'Open' : done ? 'Review' : started ? 'Continue' : 'Start'}>
      {/* The slot has a fixed height for learners (the only ones with progress), so the bar arriving
          from its own read moves nothing: no layout shift. */}
      {learner && (
        <div className="h-8 shrink-0" data-testid="progress-slot">
          {loading ? (
            <Skeleton className="h-7 w-full" />
          ) : (
            progress &&
            progress.totalRequired > 0 && (
              <ProgressBar
                percent={progress.percent}
                label={`Progress in ${o.title}`}
                detail={`${progress.completedRequired} of ${progress.totalRequired}`}
              />
            )
          )}
        </div>
      )}
    </CourseCard>
  );
}

export function MyCourses({
  courses,
  progress,
}: {
  courses: UseQueryResult<{ items: OfferingDto[] }>;
  progress: UseQueryResult<MyOfferingsProgress>;
}) {
  const items = courses.data?.items ?? [];
  const progressOf = new Map(progress.data?.offerings.map((p) => [p.offeringId, p]));
  return (
    <section aria-labelledby="my-courses">
      <h2 id="my-courses" className="mb-3 text-[1.3125rem] text-navy-deep">
        My courses
      </h2>
      {courses.isLoading ? (
        <div role="status" aria-label="Loading your courses" className="grid gap-3 sm:grid-cols-2">
          {[0, 1].map((n) => (
            <Skeleton key={n} className="h-32 w-full" />
          ))}
        </div>
      ) : courses.isError ? (
        <ErrorState
          title="Could not load your courses"
          error={courses.error}
          onRetry={() => void courses.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={BooksIcon}
          title="You are not in any course yet"
          description="When you are added to a course, or your section is, it shows up here."
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((o) => (
            <HomeCourseCard
              key={o.id}
              o={o}
              progress={progressOf.get(o.id)}
              loading={progress.isLoading}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function formatPosition(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function ResumeCard({ resume }: { resume: NonNullable<Resume> }) {
  return (
    <section aria-labelledby="continue">
      <h2 id="continue" className="mb-3 text-[1.3125rem] text-navy-deep">
        Continue where you left off
      </h2>
      <Link
        to={`/offerings/${resume.offeringId}/items/${resume.itemId}` as '/'}
        className="card flex min-h-[4.25rem] items-center gap-4 p-4"
      >
        <Icon
          icon={resume.kind === 'video' ? PlayCircleIcon : FileTextIcon}
          size="lg"
          className="shrink-0 text-navy"
        />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{resume.itemTitle}</span>
          <span className="block text-sm text-muted-foreground">
            {resume.offeringTitle}
            {resume.kind === 'video' && resume.positionSeconds > 0
              ? ` · resumes at ${formatPosition(resume.positionSeconds)}`
              : ''}
          </span>
        </span>
        <Icon icon={ArrowRightIcon} className="text-link" />
      </Link>
    </section>
  );
}
