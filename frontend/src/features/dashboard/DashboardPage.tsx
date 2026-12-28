import type { MyOfferingsProgress, OfferingDto } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useCapabilities } from '../../app/capabilities';
import { ApiError } from '../../shared/api/client';
import { Icon } from '../../shared/ui/icon';
import {
  ArrowRightIcon,
  BooksIcon,
  CalendarBlankIcon,
  TreeStructureIcon,
  UploadSimpleIcon,
  UsersThreeIcon,
} from '../../shared/ui/icons';
import { Skeleton } from '../../shared/ui/states';
import { StatusPill } from '../../shared/ui/status';
import { analyticsKeys, getLearnerDashboard } from '../analytics/analytics.api';
import { LearnerDashboardSection } from '../analytics/LearnerDashboardSection';
import { usePermissions } from '../auth/useMe';
import { courseKeys, listMyCourses } from '../courses/courses.api';
import { useMyAvatar } from '../me/avatar.api';
import { getOwnProfile, profileKeys } from '../me/profile.api';
import { getMyOfferingsProgress, progressKeys } from '../progress/progress.api';
import { useTenantInfo } from '../tenant/useTenantInfo';
import { AdminHome } from './AdminHome';
import { MyCourses, ResumeCard } from './HomeCourses';
import { LatestNotifications } from './LatestNotifications';
import { StatTile } from './StatTile';
import { TeachingSummary } from './TeachingSummary';
import { TodayPage } from './TodayPage';
import { greetingFor, WelcomePanel } from './WelcomePanel';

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
  const { learns, ready } = useCapabilities();
  // asked for next to the course list, not after it: the Today page (and the learner section) need it first
  useQuery({
    queryKey: analyticsKeys.learner,
    queryFn: ({ signal }) => getLearnerDashboard(signal),
    enabled: !has('report.view'),
    staleTime: 60_000,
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
  const teaches = items.some(
    (o) => o.myParticipation === 'instructor' || o.myParticipation === 'assistant',
  );
  const runs = has('report.view') || has('gradebook.approve') || has('privacy.erasure.approve');
  const courses = <MyCourses courses={mine} progress={progress} />;
  const tools = !runs && shortcuts.length > 0 && (
    <section aria-labelledby="tools">
      <h2 id="tools" className="mb-3 text-[1.3125rem] text-navy-deep">
        Administration
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shortcuts.map((s) => (
          <li key={s.to}>
            <Link to={s.to as '/'} className="card flex h-full items-start gap-3 p-4">
              <Icon icon={s.icon} className="shrink-0 text-navy-deep" />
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
  // Someone who only learns has the Today page. Until the participation list says who this is, the same component shows its
  // head, so that head is drawn once: the words of the page are there at the first paint.
  if (!runs && (!ready || (learns && !teaches))) return <TodayPage courses={mine} />;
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
      {resume && <ResumeCard resume={resume} />}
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
        label="Enrolled courses"
        value={mine.length}
        to={canBrowse ? '/offerings' : undefined}
      />
      <StatTile
        label="Completed courses"
        value={progress ? finished : undefined}
        hint={progress ? `of ${rated.length} with required work` : undefined}
        tone={finished > 0 ? 'success' : 'neutral'}
      />
      <StatTile
        label="Average progress"
        value={progress ? (average === null ? '—' : `${average}%`) : undefined}
        hint="of required items"
      />
      <StatTile
        label="Day streak"
        value={dash.isError ? null : dash.data?.streak}
        hint={dash.data && dash.data.streak >= 2 ? 'days in a row' : 'only you can see this'}
        tone={dash.data && dash.data.streak >= 2 ? 'success' : 'neutral'}
      />
      <StatTile
        label="Due in 14 days"
        value={dash.isError ? null : dash.data?.dueTotal}
        hint={soon > 0 ? `${soon} within 3 days` : 'nothing within 3 days'}
        tone={soon > 0 ? 'warning' : 'neutral'}
      />
      <StatTile
        label="Grades released"
        value={dash.isError ? null : dash.data?.releasedTotal}
        hint="recently"
      />
    </ul>
  );
}
