import type { MyOfferingsProgress, OfferingDto, ProfileDto } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useCapabilities } from '../../app/capabilities';
import { ApiError, api } from '../../shared/api/client';
import { Icon } from '../../shared/ui/icon';
import {
  ArrowRightIcon,
  BooksIcon,
  CalendarBlankIcon,
  CertificateIcon,
  CheckCircleIcon,
  ClockIcon,
  FileTextIcon,
  FireIcon,
  PlayCircleIcon,
  TreeStructureIcon,
  UploadSimpleIcon,
  UsersThreeIcon,
} from '../../shared/ui/icons';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states';
import { StatusPill } from '../../shared/ui/status';
import { analyticsKeys, getLearnerDashboard } from '../analytics/analytics.api';
import { LearnerDashboardSection } from '../analytics/LearnerDashboardSection';
import { usePermissions } from '../auth/useMe';
import { CourseCard } from '../courses/CourseCard';
import { courseKeys, listMyCourses } from '../courses/courses.api';
import { useMyAvatar } from '../me/avatar.api';
import { getOwnProfile, profileKeys } from '../me/profile.api';
import { ProgressBar } from '../progress/ProgressBar';
import { getMyOfferingsProgress, progressKeys } from '../progress/progress.api';
import { useTenantInfo } from '../tenant/useTenantInfo';
import { AdminHome } from './AdminHome';
import { LatestNotifications } from './LatestNotifications';
import { StatTile } from './StatTile';
import { TeachingSummary } from './TeachingSummary';
import { greetingFor, WelcomePanel } from './WelcomePanel';

type OfferingProgress = MyOfferingsProgress['offerings'][number];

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
  const info = useTenantInfo();
  const myAvatar = useMyAvatar();
  const profileQ = useQuery({
    // the details read answers 200 also for a person with no profile row (profile: null): no 404 on the home page of an administrator
    queryKey: profileKeys.own,
    queryFn: ({ signal }) => getOwnProfile(signal),
    enabled: has('profile.read_own'),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const profile = profileQ.error instanceof ApiError ? undefined : profileQ.data?.profile;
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
  const learns = useCapabilities().learns;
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
  const tools = !runs && shortcuts.length > 0 && (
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
  const roleName = runs
    ? 'Institution administrator'
    : teaches && !learns
      ? 'Teaching staff'
      : 'Learner';
  const profileLine = [
    profile?.registerNumber ?? profile?.employeeId,
    profile?.designation,
    profile?.departmentCode,
    profile?.batchLabel,
    info.data?.displayName,
  ].filter(Boolean);
  return (
    <div className="space-y-8">
      <WelcomePanel
        name={me?.user.displayName ?? ''}
        photo={myAvatar.data?.url}
        variant={runs ? 'staff' : teaches ? 'faculty' : 'learner'}
        greeting={greetingFor(me?.user.displayName ?? '')}
        pill={<StatusPill meaning="info">{roleName}</StatusPill>}
        lines={[
          runs
            ? 'Your college at a glance, and what is waiting for a decision.'
            : teaches && !learns
              ? 'What needs your attention in your classes.'
              : 'Pick up where you left off and see what is coming up.',
          profileLine.length > 0 ? profileLine.join(' · ') : null,
        ].filter(Boolean)}
        action={
          teaches && !learns && !runs ? (
            <Link
              to={'/trainer' as '/'}
              className="inline-flex min-h-11 items-center gap-2 rounded-md bg-accent px-5 text-sm font-semibold text-accent-foreground hover:bg-accent-hover"
            >
              Open the grading queue
              <Icon icon={ArrowRightIcon} size="sm" />
            </Link>
          ) : undefined
        }
      />
      {learns && <LearnerKpis items={items} progress={progress.data?.offerings} />}
      {runs && <AdminHome />}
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
        // an administrator who takes part in no course: no empty course list in the way (the menu holds the tools)
        <div className="max-w-xl">
          <LatestNotifications />
        </div>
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

const DAY_MS = 86_400_000;

/** The learner's six numbers: every one from a read the page already makes (courses, progress, the learner dashboard). */
function LearnerKpis({
  items,
  progress,
}: {
  items: OfferingDto[];
  progress: MyOfferingsProgress['offerings'] | undefined;
}) {
  const canBrowse = usePermissions().has('course.read'); // learners cannot open the class list
  const dash = useQuery({
    queryKey: analyticsKeys.learner,
    queryFn: ({ signal }) => getLearnerDashboard(signal),
    staleTime: 60_000,
  });
  const mine = items.filter((o) => o.myParticipation === 'learner');
  const rated = (progress ?? []).filter(
    (p) => mine.some((o) => o.id === p.offeringId) && p.totalRequired > 0,
  );
  const average = rated.length
    ? Math.round(rated.reduce((n, p) => n + (p.percent ?? 0), 0) / rated.length)
    : null;
  const finished = rated.filter((p) => (p.percent ?? 0) >= 100).length;
  const now = Date.now();
  const due = (dash.data?.upcoming ?? []).filter(
    (e) => e.kind === 'assignment_due' || e.kind === 'assessment_closes',
  );
  const soon = due.filter((e) => new Date(e.at).getTime() - now <= 3 * DAY_MS).length;
  return (
    <ul aria-label="Your numbers" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <StatTile
        icon={BooksIcon}
        label="Enrolled courses"
        value={mine.length}
        to={canBrowse ? '/offerings' : undefined}
      />
      <StatTile
        icon={CheckCircleIcon}
        label="Completed courses"
        value={progress ? finished : undefined}
        hint={progress ? `of ${rated.length} with required work` : undefined}
        tone={finished > 0 ? 'success' : 'neutral'}
      />
      <StatTile
        icon={ClockIcon}
        label="Average progress"
        value={progress ? (average === null ? '—' : `${average}%`) : undefined}
        hint="of required items"
      />
      <StatTile
        icon={FireIcon}
        label="Day streak"
        value={dash.isError ? null : dash.data?.streak}
        hint={dash.data && dash.data.streak >= 2 ? 'days in a row' : 'only you can see this'}
        tone={dash.data && dash.data.streak >= 2 ? 'success' : 'neutral'}
      />
      <StatTile
        icon={CalendarBlankIcon}
        label="Due in 14 days"
        value={dash.isError ? null : dash.data ? due.length : undefined}
        hint={soon > 0 ? `${soon} within 3 days` : 'nothing within 3 days'}
        tone={soon > 0 ? 'warning' : 'neutral'}
      />
      <StatTile
        icon={CertificateIcon}
        label="Grades released"
        value={dash.isError ? null : dash.data ? dash.data.released.length : undefined}
        hint="recently"
      />
    </ul>
  );
}
