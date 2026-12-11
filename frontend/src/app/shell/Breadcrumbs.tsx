import { Link, useRouterState } from '@tanstack/react-router';
import { Icon } from '../../shared/ui/icon';
import { CaretRightIcon } from '../../shared/ui/icons';

export interface Crumb {
  label: string;
  to?: string;
}

const TOP: Record<string, string> = {
  members: 'Members',
  courses: 'Courses',
  offerings: 'Classes',
  teaching: 'Teaching',
  academics: 'Academic setup',
  imports: 'Import',
  audit: 'Audit log',
  settings: 'College settings',
  'analytics-settings': 'Analytics settings',
  'college-dashboard': 'College dashboard',
  gradebooks: 'Gradebook approvals',
  'grade-scales': 'Grade scales',
  notifications: 'Notifications',
  colleges: 'Colleges',
  usage: 'Usage',
  'platform-audit': 'Audit log',
  'account-erasures': 'Account erasures',
};

const FIXED: Record<string, string> = {
  '/training': 'Training programs',
  '/training/skills': 'Skills',
  '/training/rewards': 'XP and badges',
  '/training/certificates': 'Certificates',
  '/training/analytics': 'Program analytics',
  '/training/audio': 'Spoken answers',
  '/training/curriculum': 'Curriculum',
  '/ailab': 'AI Skills Lab',
  '/ailab/llm': 'LLM Lab',
  '/ailab/path': 'My career path',
  '/ailab/manage': 'Manage the lab',
  '/ailab/prompt': 'Prompt Arena',
  '/ailab/manage/prompt': 'Prompt Arena challenges',
  '/ailab/data': 'Power BI & Data Analytics',
  '/ailab/manage/data': 'Data challenges',
  '/ailab/manage/summary': 'Lab summary',
  '/ailab/security': 'Cyber Security & Ethical Hacking',
  '/ailab/manage/security': 'Security challenges',
  '/trainer': 'Grading queue',
  '/trainer/batches': 'Batch analytics',
  '/learn': 'My programs',
  '/learn/achievements': 'Achievements',
  '/learn/leaderboards': 'Leaderboards',
  '/learn/certificates': 'My certificates',
  '/me': 'My profile',
  '/me/notifications': 'My notification settings',
  '/me/data': 'My data',
  '/me/security': 'Sign-in security',
  '/settings/notifications': 'College notifications',
  '/settings/email': 'Bouncing addresses',
  '/privacy/erasure': 'Erasure requests',
  '/platform/mfa-resets': 'Two-step sign-in resets',
};

const COURSE_PAGES: Record<string, string> = {
  build: 'Content builder',
  people: 'People',
  progress: 'Class progress',
  overrides: 'Unlock for a learner',
  gradebook: 'Gradebook',
  grades: 'My grades',
  dashboard: 'Course dashboard',
  'at-risk': 'Flagged learners',
};

/** Where this page sits: its ancestors (links) and itself. Words only: names of courses and people are the page heading. */
export function crumbsFor(pathname: string, canBrowse: boolean): Crumb[] {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return [{ label: 'Home' }];
  const home: Crumb[] = canBrowse ? [] : [{ label: 'Home', to: '/' }];
  const fixed = FIXED[path];
  if (fixed) return [{ label: fixed }];
  const [first = '', id, third, fourth, fifth, sixth] = path.slice(1).split('/');
  if (first === 'training') {
    const programs: Crumb = { label: 'Training programs', to: '/training' };
    if (id === 'programs') return [programs, { label: 'Program' }];
    if (id === 'batches') return [programs, { label: 'Batch' }];
    // instructors reach the rules from their class and may not open the program list
    return [...home, { label: 'Course', to: `/offerings/${third}` }, { label: 'Unlock rules' }];
  }
  if (first === 'ailab' && id === 'prompt' && third)
    return [{ label: 'Prompt Arena', to: '/ailab/prompt' }, { label: 'Challenge' }];
  if (first === 'ailab' && id === 'data' && third)
    return [{ label: 'Power BI & Data Analytics', to: '/ailab/data' }, { label: 'Challenge' }];
  if (first === 'ailab' && id === 'security' && third)
    return [
      { label: 'Cyber Security & Ethical Hacking', to: '/ailab/security' },
      { label: 'Challenge' },
    ];
  if (first === 'trainer' && id === 'attempts')
    return [{ label: 'Grading queue', to: '/trainer' }, { label: 'Attempt' }];
  if (first === 'trainer' && id === 'import' && third)
    return [
      { label: 'Question bank', to: `/courses/${third}/questions` },
      { label: 'Import many questions' },
    ];
  if (first === 'learn' && id === 'programs')
    return [{ label: 'My programs', to: '/learn' }, { label: 'Program' }];
  if (first === 'offerings' && id) {
    const base: Crumb[] = [...home, ...(canBrowse ? [{ label: 'Classes', to: '/offerings' }] : [])];
    if (!third) return [...base, { label: 'Course' }];
    const course: Crumb = { label: 'Course', to: `/offerings/${id}` };
    if (third === 'attempts')
      return [...base, course, { label: fifth === 'result' ? 'Result' : 'Exam' }];
    if (third === 'items') {
      if (!fifth) return [...base, course, { label: 'Lesson' }];
      const item: Crumb = { label: 'Lesson', to: `/offerings/${id}/items/${fourth}` };
      const label =
        fifth === 'grading' || sixth === 'grading'
          ? 'Grading'
          : fifth === 'assessment'
            ? 'Assessment settings'
            : 'Assignment settings';
      return [...base, course, item, { label }];
    }
    return [...base, course, { label: COURSE_PAGES[third] ?? 'Course' }];
  }
  if (first === 'courses' && id)
    return [
      ...home,
      ...(canBrowse ? [{ label: 'Courses', to: '/courses' }] : []),
      { label: third === 'rubrics' ? 'Rubrics' : 'Question bank' },
    ];
  const top = TOP[first];
  if (!top) return [...home];
  if (!id) return [...home, { label: top }];
  const detail = first === 'members' ? 'Member' : first === 'imports' ? 'Import' : 'College';
  return [...home, { label: top, to: `/${first}` }, { label: `${detail} details` }];
}

export function Breadcrumbs({ canBrowse }: { canBrowse: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const crumbs = crumbsFor(pathname, canBrowse);
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {crumbs.map((c, n) => {
          const last = n === crumbs.length - 1;
          return (
            // on a phone only the current page is named
            <li
              key={`${c.label}-${c.to ?? ''}`}
              className={last ? 'flex min-w-0 items-center' : 'hidden items-center gap-1.5 sm:flex'}
            >
              {c.to && !last ? (
                <Link
                  to={c.to as '/'}
                  className="inline-flex min-h-9 items-center text-muted-foreground hover:text-foreground hover:underline"
                >
                  {c.label}
                </Link>
              ) : (
                <span aria-current="page" className="truncate font-display font-semibold">
                  {c.label}
                </span>
              )}
              {!last && <Icon icon={CaretRightIcon} size="xs" className="text-muted-foreground" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
