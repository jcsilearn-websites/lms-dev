import type { MeResponse } from '@lms/backend/contracts';
import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type RouterHistory,
  redirect,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { meKey } from '../features/auth/auth.api';
import { LoginPage } from '../features/auth/LoginPage';
import { loadMe, meQueryOptions } from '../features/auth/useMe';
import { setStepUpHandler } from '../shared/api/client';
import { safeRedirect } from '../shared/utils/redirect';
import { RouteCrash } from './ErrorBoundary';
import { hostKind } from './host';
import { RootLayout } from './RootLayout';

// TanStack Router, code-based route tree. Why this router: typed and validated search params (the
// members filters live in the URL and can be shared), `defaultPreload: 'intent'` loads a route's code
// and data on hover/focus, and lazy route components give per-route chunks. Only the login page is in
// the entry chunk (it is what a visitor sees first); every other screen is a lazy chunk. A loader that
// prefetches imports its feature's API module DYNAMICALLY, for the same reason (the entry budget is 125 KB).

// a sensitive request that needs the second step again opens its dialog (a chunk of its own, loaded only then)
setStepUpHandler(() => import('../shared/mfa/stepUpDialog').then((m) => m.askStepUp()));

export interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: RootLayout });

// ---- public screens (no session needed)
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const redirect = safeRedirect(search.redirect);
    return redirect ? { redirect } : {};
  },
  // already signed in (the session is in the cache): go to the app, no extra request on the login page
  beforeLoad: ({ context, search }) => {
    if (context.queryClient.getQueryData(meKey)) {
      throw redirect({ to: search.redirect ?? '/' });
    }
  },
  component: LoginPage,
});
const forgotRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  component: lazyRouteComponent(
    () => import('../features/auth/ForgotPasswordPage'),
    'ForgotPasswordPage',
  ),
});
const resetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s.token === 'string' ? { token: s.token } : {},
  component: lazyRouteComponent(
    () => import('../features/auth/ResetPasswordPage'),
    'ResetPasswordPage',
  ),
});
const acceptRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/accept-invite',
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s.token === 'string' ? { token: s.token } : {},
  component: lazyRouteComponent(
    () => import('../features/auth/AcceptInvitePage'),
    'AcceptInvitePage',
  ),
});

// the common sign-in page (main address only) and the landing of its handoff (college hosts only): lazy chunks, off the entry's budget
const commonLoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: lazyRouteComponent(
    () => import('../features/auth/CommonLoginPage'),
    'CommonLoginPage',
  ),
});
const commonIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/login' });
  },
});
const handoffRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/auth/handoff',
  component: lazyRouteComponent(() => import('../features/auth/HandoffPage'), 'HandoffPage'),
});

// the page behind the e-mailed two-step sign-in link: public (the link AND the password decide), also while signed in
const mfaEnrolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mfa/enrol',
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s.token === 'string' ? { token: s.token } : {},
  component: lazyRouteComponent(() => import('../features/mfa/EnrolPage'), 'EnrolPage'),
});

// the page behind an email's "stop emails about ..." link: public, the signed token decides (opening it changes nothing)
const unsubscribeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/unsubscribe',
  validateSearch: (s: Record<string, unknown>): { t?: string } =>
    typeof s.t === 'string' ? { t: s.t } : {},
  component: lazyRouteComponent(
    () => import('../features/notifications/UnsubscribePage'),
    'UnsubscribePage',
  ),
});

// ---- signed-in frame
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async ({ context, location }) => {
    const me = await loadMe((o) => context.queryClient.ensureQueryData(o));
    if (!me) {
      const back = safeRedirect(location.href);
      throw redirect({ to: '/login', search: back ? { redirect: back } : {} });
    }
    return { me };
  },
  // a chunk of its own: nobody pays for the navigation on the sign-in page
  component: lazyRouteComponent(() => import('./AppShell'), 'AppShell'),
});

/** A loader's head start on the data: never awaited, and a failure (the chunk or the request) is the page's to show. */
const prefetch = (work: Promise<unknown>): void => {
  work.catch(() => {});
};

/** Hide-and-redirect guard: the backend enforces permissions; this just avoids dead screens. */
function requires(permission: string) {
  return ({ context }: { context: RouterContext }) => {
    const me = context.queryClient.getQueryData<MeResponse>(meKey);
    if (!me?.permissions.includes(permission)) throw redirect({ to: '/' });
  };
}

const lazyPage = <T extends Record<string, unknown>>(
  load: () => Promise<T>,
  name: keyof T & string,
) => lazyRouteComponent(load as never, name as never);

const child = (
  path: string,
  component: ReturnType<typeof lazyPage>,
  permission?: string,
  extra = {},
) =>
  createRoute({
    getParentRoute: () => appRoute,
    path,
    component,
    ...(permission ? { beforeLoad: requires(permission) } : {}),
    ...extra,
  });

const homeRoute = child(
  '/',
  lazyPage(() => import('../features/dashboard/DashboardPage'), 'DashboardPage'),
);
// the platform area has no dashboard: its home is the list of colleges
const platformHomeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/colleges' as '/' });
  },
});

const meRoute = child(
  '/me',
  lazyPage(() => import('../features/me/MePage'), 'MePage'),
);

// Search params of the members list are the filters: validated here, shareable as a URL.
const membersSearch = (s: Record<string, unknown>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const k of [
    'q',
    'role',
    'status',
    'profileType',
    'departmentId',
    'programId',
    'batchId',
    'sectionId',
  ]) {
    if (typeof s[k] === 'string' && s[k]) out[k] = s[k] as string;
  }
  return out;
};
const membersRoute = child(
  '/members',
  lazyPage(() => import('../features/members/MembersPage'), 'MembersPage'),
  'member.read',
  {
    validateSearch: membersSearch,
    // preload on hover/focus: start the first page and the department options (not awaited)
    loader: ({
      context,
      location,
    }: {
      context: RouterContext;
      location: { search: Record<string, unknown> };
    }) => {
      // with filters in the URL the page asks for exactly that list itself: do not fetch the plain one too
      if (Object.keys(location.search).length > 0) return;
      const { queryClient } = context;
      prefetch(
        import('../features/members/members.api').then((m) => m.prefetchMembers(queryClient)),
      );
      prefetch(
        import('../features/academics/academics.api').then((m) =>
          m.prefetchDepartments(queryClient),
        ),
      );
    },
  },
);
const memberRoute = child(
  '/members/$userId',
  lazyPage(() => import('../features/members/MemberDetailPage'), 'MemberDetailPage'),
  'member.read',
);
const coursesRoute = child(
  '/courses',
  lazyPage(() => import('../features/courses/CoursesPage'), 'CoursesPage'),
  'course.read',
);
const offeringsRoute = child(
  '/offerings',
  lazyPage(() => import('../features/courses/OfferingsPage'), 'OfferingsPage'),
  'course.read',
);
// offering routes are open to any member: the API answers 404 for an offering they do not take part in
const offeringRoute = child(
  '/offerings/$id',
  lazyPage(() => import('../features/courses/OfferingPage'), 'OfferingPage'),
);
// the builder: its own lazy chunk (dnd-kit); the rich-text editor is a further chunk loaded by it
const builderRoute = child(
  '/offerings/$id/build',
  lazyPage(() => import('../features/courses/BuilderPage'), 'BuilderPage'),
);
const classProgressRoute = child(
  '/offerings/$id/progress',
  lazyPage(() => import('../features/progress/ClassProgressPage'), 'ClassProgressPage'),
);
const overridesRoute = child(
  '/offerings/$id/overrides',
  lazyPage(() => import('../features/courses/OverridesPage'), 'OverridesPage'),
);
const peopleRoute = child(
  '/offerings/$id/people',
  lazyPage(() => import('../features/courses/PeoplePage'), 'PeoplePage'),
);
const itemRoute = child(
  '/offerings/$id/items/$itemId',
  lazyPage(() => import('../features/courses/ItemPage'), 'ItemPage'),
);
// assessments (step 9). The exam screen is its own small chunk (no editor, no validators); the question bank, builder and
// grading are lazy chunks of their own. The API decides who may do what (404 / 403): participation in a course is
// not an account permission, so no route guard here.
const examRoute = child(
  '/offerings/$id/attempts/$attemptId/take',
  lazyPage(() => import('../features/assessments/exam/ExamPage'), 'ExamPage'),
);
const resultRoute = child(
  '/offerings/$id/attempts/$attemptId/result',
  lazyPage(() => import('../features/assessments/ResultPage'), 'ResultPage'),
);
const assessmentBuilderRoute = child(
  '/offerings/$id/items/$itemId/assessment',
  lazyPage(
    () => import('../features/assessments/builder/AssessmentBuilderPage'),
    'AssessmentBuilderPage',
  ),
);
const gradingRoute = child(
  '/offerings/$id/items/$itemId/grading',
  lazyPage(() => import('../features/assessments/grading/GradingPage'), 'GradingPage'),
);
// assignments (step 10): the builder, the grading screen and the rubrics are lazy chunks of their own; the learner's page is
// part of the item page. The API decides who may do what (404 / 403).
const assignmentBuilderRoute = child(
  '/offerings/$id/items/$itemId/assignment',
  lazyPage(() => import('../features/assignments/AssignmentBuilderPage'), 'AssignmentBuilderPage'),
);
const assignmentGradingRoute = child(
  '/offerings/$id/items/$itemId/assignment/grading',
  lazyPage(() => import('../features/assignments/AssignmentGradingPage'), 'AssignmentGradingPage'),
);
const rubricsRoute = child(
  '/courses/$courseId/rubrics',
  lazyPage(() => import('../features/assignments/RubricsPage'), 'RubricsPage'),
);
// gradebook (step 11): the grid page, the learner's grades, the approval queue and the grade scales are lazy chunks. The grid and
// its virtualizer are reachable from nothing else (`pnpm bundle:check`). The API decides who may do what.
const gradebookRoute = child(
  '/offerings/$id/gradebook',
  lazyPage(() => import('../features/gradebook/GradebookPage'), 'GradebookPage'),
  undefined,
  {
    // the data starts loading while the (lazy) page code does: not awaited, a failure is the page's to show
    loader: ({ context, params }: { context: RouterContext; params: { id: string } }) => {
      prefetch(
        import('../features/gradebook/gradebook.api').then((m) =>
          m.prefetchGradebook(context.queryClient, params.id),
        ),
      );
    },
  },
);
const myGradesRoute = child(
  '/offerings/$id/grades',
  lazyPage(() => import('../features/gradebook/LearnerGradesPage'), 'LearnerGradesPage'),
);
const approvalsRoute = child(
  '/gradebooks',
  lazyPage(() => import('../features/gradebook/ApprovalQueuePage'), 'ApprovalQueuePage'),
  'gradebook.approve',
);
const gradeScalesRoute = child(
  '/grade-scales',
  lazyPage(() => import('../features/gradebook/GradeScalesPage'), 'GradeScalesPage'),
  'gradescale.manage',
);
// analytics (step 12): every dashboard is its own lazy chunk (the learner's lives in the home page and loads no chart code)
const teachingRoute = child(
  '/teaching',
  lazyPage(() => import('../features/analytics/TeachingDashboardPage'), 'TeachingDashboardPage'),
);
const offeringDashboardRoute = child(
  '/offerings/$id/dashboard',
  lazyPage(() => import('../features/analytics/OfferingDashboardPage'), 'OfferingDashboardPage'),
);
const atRiskRoute = child(
  '/offerings/$id/at-risk',
  lazyPage(() => import('../features/analytics/AtRiskPage'), 'AtRiskPage'),
);
const collegeDashboardRoute = child(
  '/college-dashboard',
  lazyPage(() => import('../features/analytics/AdminDashboardPage'), 'AdminDashboardPage'),
  'report.view',
);
const analyticsSettingsRoute = child(
  '/analytics-settings',
  lazyPage(() => import('../features/analytics/AnalyticsSettingsPage'), 'AnalyticsSettingsPage'),
  'tenant.manage',
);
const usageRoute = child(
  '/usage',
  lazyPage(() => import('../features/analytics/PlatformUsagePage'), 'PlatformUsagePage'),
  'platform.usage.read',
);
const bankRoute = child(
  '/courses/$courseId/questions',
  lazyPage(() => import('../features/assessments/bank/BankPage'), 'BankPage'),
);
const academicsRoute = child(
  '/academics',
  lazyPage(() => import('../features/academics/AcademicsPage'), 'AcademicsPage'),
  'academic.manage',
);
const importsRoute = child(
  '/imports',
  lazyPage(() => import('../features/imports/ImportsPage'), 'ImportsPage'),
  'import.run',
);
const importRoute = child(
  '/imports/$id',
  lazyPage(() => import('../features/imports/ImportDetailPage'), 'ImportDetailPage'),
  'import.run',
);
const auditRoute = child(
  '/audit',
  lazyPage(() => import('../features/audit/AuditPage'), 'CollegeAuditPage'),
  'audit.read',
);
const settingsRoute = child(
  '/settings',
  lazyPage(() => import('../features/settings/SettingsPage'), 'SettingsPage'),
  'tenant.manage',
);

// ---- notifications (step 13): the list on both hosts, preferences for members, settings and suppressions for admins
const notificationsRoute = child(
  '/notifications',
  lazyPage(() => import('../features/notifications/NotificationsPage'), 'NotificationsPage'),
);
const myNotificationsRoute = child(
  '/me/notifications',
  lazyPage(
    () => import('../features/notifications/NotificationPreferencesPage'),
    'NotificationPreferencesPage',
  ),
);
const myDataRoute = child(
  '/me/data',
  lazyPage(() => import('../features/privacy/MyDataPage'), 'MyDataPage'),
);
const notificationSettingsRoute = child(
  '/settings/notifications',
  lazyPage(
    () => import('../features/notifications/NotificationSettingsPage'),
    'NotificationSettingsPage',
  ),
  'notification.settings.manage',
);
const erasureRequestsRoute = child(
  '/privacy/erasure',
  lazyPage(() => import('../features/privacy/ErasureRequestsPage'), 'ErasureRequestsPage'),
  'privacy.erasure.approve',
);
const accountErasuresRoute = child(
  '/account-erasures',
  lazyPage(() => import('../features/privacy/AccountErasuresPage'), 'AccountErasuresPage'),
  'platform.account_erasure.manage',
);
// two-step sign-in (step 14c): my own on both hosts, the resets on the admin host
const securityRoute = child(
  '/me/security',
  lazyPage(() => import('../features/mfa/SecurityPage'), 'SecurityPage'),
);
const mfaResetsRoute = child(
  '/platform/mfa-resets',
  lazyPage(() => import('../features/mfa/MfaResetsPage'), 'MfaResetsPage'),
  'platform.mfa_reset.manage',
);
const emailSuppressionsRoute = child(
  '/settings/email',
  lazyPage(
    () => import('../features/notifications/EmailSuppressionsPage'),
    'EmailSuppressionsPage',
  ),
  'email.suppression.manage',
);

const collegesRoute = child(
  '/colleges',
  lazyPage(() => import('../features/platform/CollegesPage'), 'CollegesPage'),
  'platform.tenant.read',
);
const collegeRoute = child(
  '/colleges/$id',
  lazyPage(() => import('../features/platform/CollegeDetailPage'), 'CollegeDetailPage'),
  'platform.tenant.read',
);
const platformAuditRoute = child(
  '/platform-audit',
  lazyPage(() => import('../features/audit/AuditPage'), 'PlatformAuditPage'),
  'platform.audit.read',
);

// One lazy section per area (IRC screens): its component, and a loader that starts the page's code and first data together.
function section<K extends string>(
  load: () => Promise<
    Record<K, () => ReactNode> & { preload(queryClient: QueryClient, path: string): void }
  >,
  name: K,
) {
  const loader = ({
    context,
    location,
  }: {
    context: RouterContext;
    location: { pathname: string };
  }) => prefetch(load().then((m) => m.preload(context.queryClient, location.pathname)));
  return [lazyRouteComponent(load, name), { loader }] as const;
}
// the learner's training screens and the public certificate check
const [learning, learnStart] = section(
  () => import('../features/learning/LearningSection'),
  'LearningSection',
);
const learnRoute = child('/learn', learning, undefined, learnStart);
const learnPagesRoute = child('/learn/$', learning, undefined, learnStart);
// the trainer's screens
const [trainer, trainerStart] = section(
  () => import('../features/trainer/TrainerSection'),
  'TrainerSection',
);
const trainerRoute = child('/trainer', trainer, undefined, trainerStart);
const trainerPagesRoute = child('/trainer/$', trainer, undefined, trainerStart);
// AI Skills Lab
const [ailab, ailabStart] = section(() => import('../features/ailab/AilabSection'), 'AilabSection');
const ailabRoute = child('/ailab', ailab, undefined, ailabStart);
const ailabPagesRoute = child('/ailab/$', ailab, undefined, ailabStart);
// the administrator's training screens
const [training, trainingStart] = section(
  () => import('../features/training/TrainingSection'),
  'TrainingSection',
);
const trainingRoute = child('/training', training, undefined, trainingStart);
const trainingPagesRoute = child('/training/$', training, undefined, trainingStart);
// no session needed; on the main address and on college addresses
const verifyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verify/$code',
  component: learning,
});

const publicRoutes = [
  verifyRoute,
  loginRoute,
  forgotRoute,
  resetRoute,
  acceptRoute,
  unsubscribeRoute,
  mfaEnrolRoute,
  handoffRoute,
];

/**
 * ONE tree per host kind. addChildren() mutates the route objects it is called on, so the two trees
 * must never be built side by side: the one built last would silently replace the other's children.
 */
function buildRouteTree() {
  // the main address: one sign-in page and nothing else (no session ever lives there)
  if (hostKind === 'common')
    return rootRoute.addChildren([commonLoginRoute, commonIndexRoute, verifyRoute]);
  const children =
    hostKind === 'admin'
      ? [
          platformHomeRoute,
          collegesRoute,
          collegeRoute,
          usageRoute,
          platformAuditRoute,
          accountErasuresRoute,
          notificationsRoute,
          securityRoute,
          mfaResetsRoute,
        ]
      : [
          homeRoute,
          learnRoute,
          learnPagesRoute,
          trainerRoute,
          trainerPagesRoute,
          ailabRoute,
          ailabPagesRoute,
          trainingRoute,
          trainingPagesRoute,
          meRoute,
          membersRoute,
          memberRoute,
          coursesRoute,
          offeringsRoute,
          offeringRoute,
          classProgressRoute,
          overridesRoute,
          builderRoute,
          peopleRoute,
          itemRoute,
          examRoute,
          resultRoute,
          assessmentBuilderRoute,
          gradingRoute,
          assignmentBuilderRoute,
          gradebookRoute,
          teachingRoute,
          offeringDashboardRoute,
          atRiskRoute,
          collegeDashboardRoute,
          analyticsSettingsRoute,
          myGradesRoute,
          approvalsRoute,
          gradeScalesRoute,
          assignmentGradingRoute,
          rubricsRoute,
          bankRoute,
          academicsRoute,
          importsRoute,
          importRoute,
          auditRoute,
          settingsRoute,
          notificationsRoute,
          myNotificationsRoute,
          myDataRoute,
          notificationSettingsRoute,
          erasureRequestsRoute,
          emailSuppressionsRoute,
          securityRoute,
        ];
  return rootRoute.addChildren([...publicRoutes, appRoute.addChildren(children)]);
}

export function createAppRouter(queryClient: QueryClient, history?: RouterHistory) {
  return createRouter({
    ...(history ? { history } : {}),
    routeTree: buildRouteTree(),
    context: { queryClient },
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    defaultErrorComponent: RouteCrash,
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}

export { meQueryOptions };
