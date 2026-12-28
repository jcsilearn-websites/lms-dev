// What the side menu offers, in groups. Entries are shown by PERMISSION (and, for teaching, by course participation): hiding is
// cosmetic, the API checks every request.

export interface NavItem {
  to: string;
  label: string;
  /** shown when the user holds this permission (undefined = everyone signed in) */
  permission?: string;
  /** only for people who instruct or assist in a course */
  teaching?: true;
  /** only for people who take part as a learner in a course (an administrator or an instructor who does not learn never sees it) */
  learning?: true;
}

export interface NavGroup {
  /** heading of the group */
  heading?: string;
  /** the heading names studying: somebody who does not study gets the entries without it */
  learnerHeading?: true;
  items: NavItem[];
}

const learner = (n: NavItem): NavItem => ({ ...n, learning: true });
const teaching = (n: NavItem): NavItem => ({ ...n, teaching: true });

const item = (to: string, label: string, permission?: string): NavItem => ({
  to,
  label,
  ...(permission ? { permission } : {}),
});

export const TENANT_NAV: NavGroup[] = [
  {
    heading: 'Study',
    learnerHeading: true,
    items: [
      item('/', 'Home'),
      learner(item('/learn', 'My programs')),
      learner(item('/ailab', 'AI Skills Lab', 'ailab.use')),
      learner(item('/ailab/path', 'My career path', 'ailab.use')),
    ],
  },
  {
    heading: 'My record',
    items: [
      learner(item('/learn/achievements', 'Achievements')),
      learner(item('/learn/leaderboards', 'Leaderboards')),
      learner(item('/learn/certificates', 'My certificates')),
    ],
  },
  {
    heading: 'Teaching',
    items: [teaching(item('/teaching', 'Teaching dashboard'))],
  },
  {
    heading: 'Assessment',
    items: [
      teaching(item('/trainer', 'Grading queue')),
      item('/gradebooks', 'Gradebook approvals', 'gradebook.approve'),
      item('/grade-scales', 'Grade scales', 'gradescale.manage'),
    ],
  },
  {
    heading: 'College',
    items: [
      item('/college-dashboard', 'College dashboard', 'report.view'),
      item('/members', 'Members', 'member.read'),
      item('/imports', 'Import', 'import.run'),
      item('/academics', 'Academic setup', 'academic.manage'),
      item('/courses', 'Courses', 'course.read'),
      item('/offerings', 'Classes', 'course.read'),
    ],
  },
  {
    heading: 'Programs',
    items: [
      item('/training', 'Training programs', 'training.manage'),
      item('/training/curriculum', 'Curriculum', 'training.manage'),
      item('/training/skills', 'Skills', 'skill.manage'),
      item('/training/rewards', 'XP and badges', 'reward.manage'),
      item('/training/certificates', 'Certificates', 'certificate.read'),
      item('/training/audio', 'Spoken answers', 'privacy.erasure.approve'),
      item('/ailab/manage/summary', 'AI lab summary', 'ailab.manage'),
      item('/ailab/manage', 'Manage the AI lab', 'ailab.manage'),
    ],
  },
  {
    heading: 'Reports',
    items: [
      teaching(item('/trainer/batches', 'Batch analytics')),
      item('/training/analytics', 'Program analytics', 'training.manage'),
      item('/audit', 'Audit log', 'audit.read'),
    ],
  },
  {
    heading: 'Settings',
    items: [
      item('/settings', 'College settings', 'tenant.manage'),
      item('/analytics-settings', 'Analytics settings', 'tenant.manage'),
      item('/settings/notifications', 'College notifications', 'notification.settings.manage'),
      item('/settings/email', 'Bouncing addresses', 'email.suppression.manage'),
      item('/privacy/erasure', 'Erasure requests', 'privacy.erasure.approve'),
    ],
  },
];

export const PLATFORM_NAV: NavGroup[] = [
  { items: [item('/', 'Overview')] },
  {
    heading: 'Platform',
    items: [
      item('/colleges', 'Colleges', 'platform.tenant.read'),
      item('/usage', 'Usage', 'platform.usage.read'),
    ],
  },
  {
    heading: 'Security and compliance',
    items: [
      item('/account-erasures', 'Account erasures', 'platform.account_erasure.manage'),
      item('/platform/mfa-resets', 'Two-step sign-in resets', 'platform.mfa_reset.manage'),
      item('/platform-audit', 'Audit log', 'platform.audit.read'),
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
    .map(({ heading, learnerHeading, ...g }) => ({
      ...g,
      ...(heading && (learns || !learnerHeading) ? { heading } : {}),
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
