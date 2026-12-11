import * as i from '../../shared/ui/icons';

// What the sidebar offers. Entries are shown by PERMISSION (and, for teaching, by course participation): hiding is cosmetic,
// the API checks every request.

export interface NavItem {
  to: string;
  label: string;
  icon: string;
  /** the filled icon of the active entry */
  active: string;
  /** shown when the user holds this permission (undefined = everyone signed in) */
  permission?: string;
  /** only for people who instruct or assist in a course */
  teaching?: true;
  /** only for people who take part as a learner in a course (an administrator or an instructor who does not learn never sees it) */
  learning?: true;
}

export interface NavGroup {
  /** heading of the group; the first group has none */
  heading?: string;
  items: NavItem[];
}

const learner = (n: NavItem): NavItem => ({ ...n, learning: true });

const item = (
  to: string,
  label: string,
  icon: string,
  active: string,
  permission?: string,
): NavItem => ({ to, label, icon, active, ...(permission ? { permission } : {}) });

export const TENANT_NAV: NavGroup[] = [
  { items: [item('/', 'Home', i.HouseIcon, i.HouseFillIcon)] },
  {
    heading: 'My learning',
    items: [
      learner(item('/learn', 'My programs', i.PathIcon, i.PathFillIcon)),
      learner(item('/learn/achievements', 'Achievements', i.MedalIcon, i.MedalFillIcon)),
      learner(item('/learn/leaderboards', 'Leaderboards', i.RankingIcon, i.RankingFillIcon)),
      learner(
        item('/learn/certificates', 'My certificates', i.CertificateIcon, i.CertificateFillIcon),
      ),
    ],
  },
  {
    heading: 'AI Skills Lab',
    items: [
      // learners practise; staff and administrators see the lab as a summary of their class or college (the same page, a different body)
      learner(item('/ailab', 'AI Skills Lab', i.FlaskIcon, i.FlaskFillIcon, 'ailab.use')),
      item('/ailab/manage/summary', 'AI lab summary', i.FlaskIcon, i.FlaskFillIcon, 'ailab.manage'),
      item('/ailab/manage', 'Manage the AI lab', i.GearSixIcon, i.GearSixFillIcon, 'ailab.manage'),
      learner(item('/ailab/path', 'My career path', i.PathIcon, i.PathFillIcon, 'ailab.use')),
    ],
  },
  {
    heading: 'Teaching and courses',
    items: [
      {
        ...item(
          '/teaching',
          'Teaching dashboard',
          i.ChalkboardTeacherIcon,
          i.ChalkboardTeacherFillIcon,
        ),
        teaching: true,
      },
      { ...item('/trainer', 'Grading queue', i.ExamIcon, i.ExamFillIcon), teaching: true },
      {
        ...item('/trainer/batches', 'Batch analytics', i.UsersFourIcon, i.UsersFourFillIcon),
        teaching: true,
      },
      item('/courses', 'Courses', i.BooksIcon, i.BooksFillIcon, 'course.read'),
      item('/offerings', 'Classes', i.CalendarBlankIcon, i.CalendarBlankFillIcon, 'course.read'),
    ],
  },
  {
    heading: 'Training',
    items: [
      item(
        '/training',
        'Training programs',
        i.GraduationCapIcon,
        i.GraduationCapFillIcon,
        'training.manage',
      ),
      item('/training/curriculum', 'Curriculum', i.BooksIcon, i.BooksFillIcon, 'training.manage'),
      item('/training/skills', 'Skills', i.TargetIcon, i.TargetFillIcon, 'skill.manage'),
      item('/training/rewards', 'XP and badges', i.TrophyIcon, i.TrophyFillIcon, 'reward.manage'),
      item(
        '/training/certificates',
        'Certificates',
        i.SealCheckIcon,
        i.SealCheckFillIcon,
        'certificate.read',
      ),
      item(
        '/training/analytics',
        'Program analytics',
        i.ChartPieIcon,
        i.ChartPieFillIcon,
        'training.manage',
      ),
      item(
        '/training/audio',
        'Spoken answers',
        i.MicrophoneIcon,
        i.MicrophoneFillIcon,
        'privacy.erasure.approve',
      ),
    ],
  },
  {
    heading: 'People',
    items: [
      item('/members', 'Members', i.UsersThreeIcon, i.UsersThreeFillIcon, 'member.read'),
      item('/imports', 'Import', i.UploadSimpleIcon, i.UploadSimpleFillIcon, 'import.run'),
      item(
        '/academics',
        'Academic setup',
        i.TreeStructureIcon,
        i.TreeStructureFillIcon,
        'academic.manage',
      ),
    ],
  },
  {
    heading: 'Grades and insight',
    items: [
      item(
        '/college-dashboard',
        'College dashboard',
        i.ChartBarIcon,
        i.ChartBarFillIcon,
        'report.view',
      ),
      item(
        '/gradebooks',
        'Gradebook approvals',
        i.CheckSquareIcon,
        i.CheckSquareFillIcon,
        'gradebook.approve',
      ),
      item(
        '/grade-scales',
        'Grade scales',
        i.GraduationCapIcon,
        i.GraduationCapFillIcon,
        'gradescale.manage',
      ),
      item(
        '/audit',
        'Audit log',
        i.ClockCounterClockwiseIcon,
        i.ClockCounterClockwiseFillIcon,
        'audit.read',
      ),
    ],
  },
  {
    heading: 'College settings',
    items: [
      item('/settings', 'College settings', i.GearSixIcon, i.GearSixFillIcon, 'tenant.manage'),
      item(
        '/analytics-settings',
        'Analytics settings',
        i.ChartLineIcon,
        i.ChartLineFillIcon,
        'tenant.manage',
      ),
      item(
        '/settings/notifications',
        'College notifications',
        i.SlidersIcon,
        i.SlidersFillIcon,
        'notification.settings.manage',
      ),
      item(
        '/settings/email',
        'Bouncing addresses',
        i.EnvelopeSimpleIcon,
        i.EnvelopeSimpleFillIcon,
        'email.suppression.manage',
      ),
      item(
        '/privacy/erasure',
        'Erasure requests',
        i.UserMinusIcon,
        i.UserMinusFillIcon,
        'privacy.erasure.approve',
      ),
    ],
  },
];

export const PLATFORM_NAV: NavGroup[] = [
  { items: [item('/', 'Overview', i.HouseIcon, i.HouseFillIcon)] },
  {
    heading: 'Platform',
    items: [
      item('/colleges', 'Colleges', i.BuildingsIcon, i.BuildingsFillIcon, 'platform.tenant.read'),
      item('/usage', 'Usage', i.GaugeIcon, i.GaugeFillIcon, 'platform.usage.read'),
    ],
  },
  {
    heading: 'Security and compliance',
    items: [
      item(
        '/account-erasures',
        'Account erasures',
        i.UserMinusIcon,
        i.UserMinusFillIcon,
        'platform.account_erasure.manage',
      ),
      item(
        '/platform/mfa-resets',
        'Two-step sign-in resets',
        i.ShieldCheckIcon,
        i.ShieldCheckFillIcon,
        'platform.mfa_reset.manage',
      ),
      item(
        '/platform-audit',
        'Audit log',
        i.ClockCounterClockwiseIcon,
        i.ClockCounterClockwiseFillIcon,
        'platform.audit.read',
      ),
    ],
  },
];

export function visibleNav(
  groups: NavGroup[],
  has: (permission: string) => boolean,
  caps: boolean | { teaches: boolean; learns: boolean },
): NavGroup[] {
  const { teaches, learns } = typeof caps === 'boolean' ? { teaches: caps, learns: true } : caps;
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (n) =>
          (!n.permission || has(n.permission)) &&
          (!n.teaching || teaches) &&
          (!n.learning || learns),
      ),
    }))
    .filter((g) => g.items.length > 0);
}

/** The entry that is current for a path: the longest one that the path is, or lies under. */
export function activeEntry(groups: NavGroup[], pathname: string): string | undefined {
  return groups
    .flatMap((g) => g.items.map((n) => n.to))
    .filter((to) =>
      to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`),
    )
    .sort((a, b) => b.length - a.length)[0];
}
