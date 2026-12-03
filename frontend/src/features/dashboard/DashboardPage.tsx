import type { MyOfferingsProgress, OfferingDto } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Icon } from '../../shared/ui/icon';
import {
  ArrowRightIcon,
  BooksIcon,
  CalendarBlankIcon,
  FileTextIcon,
  PlayCircleIcon,
  TreeStructureIcon,
  UploadSimpleIcon,
  UsersThreeIcon,
} from '../../shared/ui/icons';
import { Badge } from '../../shared/ui/layout';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states';
import { LearnerDashboardSection } from '../analytics/LearnerDashboardSection';
import { usePermissions } from '../auth/useMe';
import { courseKeys, listMyCourses } from '../courses/courses.api';
import { ProgressBar } from '../progress/ProgressBar';
import { getMyOfferingsProgress, progressKeys } from '../progress/progress.api';
import { AdminSummary } from './AdminSummary';
import { LatestNotifications } from './LatestNotifications';
import { TeachingSummary } from './TeachingSummary';

const ROLE: Record<string, string> = {
  instructor: 'Instructor',
  assistant: 'Assistant',
  learner: 'Learner',
};

type OfferingProgress = MyOfferingsProgress['offerings'][number];

function CourseCard({
  o,
  progress,
  loading,
}: {
  o: OfferingDto;
  progress: OfferingProgress | undefined;
  loading: boolean;
}) {
  return (
    <li>
      <Link
        to={`/offerings/${o.id}` as '/'}
        className="card flex h-full min-h-32 flex-col gap-2 p-4"
      >
        <span className="text-xs text-muted-foreground">
          {o.courseCode} · {o.termName}
          {o.label ? ` · ${o.label}` : ''}
        </span>
        <span className="font-semibold">{o.title}</span>
        <span className="mt-auto flex flex-wrap gap-2">
          {o.myParticipation && <Badge>{ROLE[o.myParticipation]}</Badge>}
          {o.status === 'draft' && <Badge tone="warning">Draft</Badge>}
        </span>
        {/* The slot has a fixed height for learners (the only ones with progress), so the bar arriving
            from its own read moves nothing: no layout shift. */}
        {o.myParticipation === 'learner' && (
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
      </Link>
    </li>
  );
}

function formatPosition(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/** Home: "My courses" for everyone, plus shortcuts to the tools an administrator has. */
export function DashboardPage() {
  const { me, has } = usePermissions();
  const mine = useQuery({
    queryKey: [...courseKeys.mine, 'home'],
    queryFn: ({ signal }) => listMyCourses(undefined, signal),
  });
  // progress is a small separate read: the course cards never wait for it
  const progress = useQuery({
    queryKey: progressKeys.me,
    queryFn: ({ signal }) => getMyOfferingsProgress(signal),
    staleTime: 30_000,
  });
  const progressOf = new Map(progress.data?.offerings.map((p) => [p.offeringId, p]));
  const resume = progress.data?.resume ?? null;
  const shortcuts = [
    {
      icon: BooksIcon,
      to: '/courses',
      label: 'Courses',
      hint: 'The catalog of the college',
      perm: 'course.read',
    },
    {
      icon: CalendarBlankIcon,
      to: '/offerings',
      label: 'Classes',
      hint: 'Courses taught in a term: sections and instructors',
      perm: 'course.read',
    },
    {
      icon: UsersThreeIcon,
      to: '/members',
      label: 'Members',
      hint: 'Invite, search and manage people',
      perm: 'member.read',
    },
    {
      icon: UploadSimpleIcon,
      to: '/imports',
      label: 'Bulk import',
      hint: 'Add students or faculty from a CSV file',
      perm: 'import.run',
    },
    {
      icon: TreeStructureIcon,
      to: '/academics',
      label: 'Academic setup',
      hint: 'Years, terms, departments, batches',
      perm: 'academic.manage',
    },
  ].filter((s) => has(s.perm));

  const items = mine.data?.items ?? [];
  const learns = items.some((o) => o.myParticipation === 'learner');
  const teaches = items.some(
    (o) => o.myParticipation === 'instructor' || o.myParticipation === 'assistant',
  );
  const runs = has('report.view') || has('gradebook.approve') || has('privacy.erasure.approve');
  const courses = (
    <section aria-labelledby="my-courses">
      <h2 id="my-courses" className="mb-3 text-lg font-bold">
        My courses
      </h2>
      {mine.isLoading ? (
        <div role="status" aria-label="Loading your courses" className="grid gap-3 sm:grid-cols-2">
          {[0, 1].map((n) => (
            <Skeleton key={n} className="h-32 w-full" />
          ))}
        </div>
      ) : mine.isError ? (
        <ErrorState
          title="Could not load your courses"
          error={mine.error}
          onRetry={() => void mine.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={BooksIcon}
          title="You are not in any course yet"
          description="When you are added to a course, or your section is, it shows up here."
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((o) => (
            <CourseCard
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
  const tools = shortcuts.length > 0 && (
    <section aria-labelledby="tools">
      <h2 id="tools" className="mb-3 text-lg font-bold">
        Administration
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shortcuts.map((s) => (
          <li key={s.to}>
            <Link to={s.to as '/'} className="card flex h-full items-start gap-3 p-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                <Icon icon={s.icon} />
              </span>
              <span>
                <span className="block font-semibold">{s.label}</span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{s.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className="space-y-8">
      <header className="on-navy hero-band px-5 py-5 sm:px-7 sm:py-6">
        <h1 className="text-2xl font-bold sm:text-[1.75rem]">
          Welcome{me ? `, ${me.user.displayName}` : ''}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {runs
            ? 'Your college at a glance, and what is waiting for a decision.'
            : teaches
              ? 'What needs your attention in your courses.'
              : 'Pick up where you left off and see what is coming up.'}
        </p>
      </header>
      {runs && <AdminSummary />}
      {/* the resume card arrives with the progress read: its space is reserved meanwhile, so the courses below do not jump */}
      {progress.isLoading && !runs && (
        <div aria-hidden="true" data-testid="resume-slot" className="h-[7.5rem]">
          <Skeleton className="mb-3 h-7 w-64" />
          <Skeleton className="h-[4.25rem] w-full" />
        </div>
      )}
      {resume && (
        <section aria-labelledby="continue">
          <h2 id="continue" className="mb-3 text-lg font-bold">
            Continue where you left off
          </h2>
          <Link
            to={`/offerings/${resume.offeringId}/items/${resume.itemId}` as '/'}
            className="card flex min-h-[4.25rem] items-center gap-4 border-primary-line bg-primary-soft p-4"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <Icon icon={resume.kind === 'video' ? PlayCircleIcon : FileTextIcon} size="lg" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display font-bold">{resume.itemTitle}</span>
              <span className="block text-sm text-muted-foreground">
                {resume.offeringTitle}
                {resume.kind === 'video' && resume.positionSeconds > 0
                  ? ` · resumes at ${formatPosition(resume.positionSeconds)}`
                  : ''}
              </span>
            </span>
            <Icon icon={ArrowRightIcon} className="text-primary" />
          </Link>
        </section>
      )}
      {runs && items.length === 0 && !mine.isLoading && !mine.isError ? (
        // an administrator who takes part in no course: the tools come first, no empty course list in the way
        <>
          {tools}
          {courses}
        </>
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-3">
          <div className="min-w-0 space-y-8 lg:col-span-2">
            {teaches && <TeachingSummary />}
            {courses}
            {tools}
          </div>
          <div className="min-w-0 space-y-8">
            <LatestNotifications />
            {/* below the courses on a phone, beside them on a wide screen: arriving later it moves no course */}
            {learns && <LearnerDashboardSection />}
          </div>
        </div>
      )}
    </div>
  );
}
