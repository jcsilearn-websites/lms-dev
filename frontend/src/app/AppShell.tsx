import { useQueryClient } from '@tanstack/react-query';
import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { logout } from '../features/auth/auth.api';
import { usePermissions } from '../features/auth/useMe';
import { useMyAvatar } from '../features/me/avatar.api';
import { EmailStatusBanner } from '../features/notifications/EmailStatusBanner';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { useTenantInfo } from '../features/tenant/useTenantInfo';
import { Logo } from '../shared/ui/brand';
import { Icon } from '../shared/ui/icon';
import { ListIcon, XIcon } from '../shared/ui/icons';
import { useMediaQuery } from '../shared/utils/useMediaQuery';
import { useCapabilities } from './capabilities';
import { hostKind } from './host';
import { Breadcrumbs } from './shell/Breadcrumbs';
import { ProfileMenu } from './shell/ProfileMenu';

const Navigation = lazy(() =>
  import('./shell/Navigation').then((m) => ({ default: m.Navigation })),
);

/** The signed-in frame: the navy top bar, the side menu (a full-width panel below 900 px) and the page. */
export function AppShell() {
  const { me, has } = usePermissions();
  const info = useTenantInfo();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const platform = hostKind === 'admin';
  const wide = useMediaQuery('(min-width: 900px)');
  const roomy = useMediaQuery('(min-width: 640px)');
  const [drawer, setDrawer] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  const caps = useCapabilities();
  const myAvatar = useMyAvatar();
  const roleLabel = platform
    ? 'Platform administrator'
    : has('tenant.manage')
      ? 'Institution administrator'
      : caps.teaches
        ? 'Teaching staff'
        : caps.learns
          ? 'Learner'
          : 'Member';

  const title = platform ? 'JCS iLearn platform' : (info.data?.displayName ?? ' ');

  const open = drawer && !wide;
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  // an exam in progress has no menu to wander into: the page draws its own bar (the result page is in the shell)
  const exam = /^\/offerings\/[^/]+\/attempts\/[^/]+\/?$/.test(pathname);

  const signOut = async () => {
    try {
      await logout();
    } catch {
      // the session may already be gone (401): leaving is the goal either way
    }
    qc.clear();
    await navigate({ to: '/login', replace: true });
  };

  const sidebar = {
    has,
    pathname,
    title,
    platform,
  };

  if (exam) {
    return (
      <main id="main" tabIndex={-1} className="min-h-screen bg-exam">
        <Outlet />
      </main>
    );
  }

  return (
    <div className="app-shell flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:border focus:border-navy focus:bg-surface focus:p-3 focus:font-semibold"
      >
        Skip to content
      </a>
      <header className="shell-chrome sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 bg-navy px-3 sm:gap-3 sm:px-5">
        {!wide && (
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={drawer}
            onClick={() => setDrawer(true)}
            className="on-navy flex min-h-11 min-w-11 items-center justify-center gap-1.5 text-sm font-semibold"
          >
            <Icon icon={ListIcon} size="lg" />
            {roomy && 'Menu'}
          </button>
        )}
        <span className="logo-plate">
          <Logo small className="h-[1.375rem] sm:h-[1.625rem]" />
        </span>
        <span aria-hidden="true" className="hidden h-7 w-px bg-navy-rule min-[900px]:block" />
        <span
          title={title}
          className="hidden min-w-0 truncate font-display text-lg font-semibold text-white min-[900px]:block"
        >
          {title}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
          <NotificationBell platform={platform} />
          <ProfileMenu
            name={me?.user.displayName ?? 'Account'}
            email={me?.user.email ?? ''}
            roleLabel={roleLabel}
            platform={platform}
            photo={myAvatar.data?.url}
            onSignOut={roomy ? undefined : () => void signOut()}
          />
          {roomy && (
            <button
              type="button"
              onClick={() => void signOut()}
              className="on-navy min-h-11 text-[0.8125rem] hover:underline"
            >
              Sign out
            </button>
          )}
        </div>
      </header>
      <div className="shell-chrome">
        <EmailStatusBanner canManage={has('email.suppression.manage')} />
      </div>

      <div className="app-shell-body flex min-w-0 flex-1">
        {wide ? (
          <aside
            aria-label="Sidebar"
            className="shell-chrome sticky top-14 h-[calc(100vh-3.5rem)] w-[14.5rem] shrink-0 border-r border-border bg-surface"
          >
            <Suspense fallback={null}>
              <Navigation {...sidebar} />
            </Suspense>
          </aside>
        ) : (
          // the native dialog gives the panel its focus trap, Escape and the backdrop
          // biome-ignore lint/a11y/useKeyWithClickEvents: <dialog> handles the keyboard itself
          <dialog
            ref={dialog}
            aria-label="Menu"
            onClose={() => setDrawer(false)}
            onClick={(e) => {
              if (e.target === dialog.current) setDrawer(false);
            }}
            className="shell-chrome m-0 h-dvh max-h-dvh w-screen max-w-none bg-surface p-0 text-foreground"
          >
            {open && (
              <div className="flex h-full flex-col">
                <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-1">
                  <span className="truncate font-display font-semibold">{title}</span>
                  <button
                    type="button"
                    aria-label="Close menu"
                    onClick={() => setDrawer(false)}
                    className="flex min-h-11 min-w-11 items-center justify-center"
                  >
                    <Icon icon={XIcon} />
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  <Suspense fallback={null}>
                    <Navigation {...sidebar} onNavigate={() => setDrawer(false)} />
                  </Suspense>
                </div>
              </div>
            )}
          </dialog>
        )}

        <main
          id="main"
          tabIndex={-1}
          className="min-w-0 flex-1 px-4 pb-12 pt-5 min-[900px]:px-10 min-[900px]:pt-7"
        >
          <div className="mx-auto w-full max-w-6xl">
            <Breadcrumbs canBrowse={platform || has('course.read')} />
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
