import { useQueryClient } from '@tanstack/react-query';
import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { logout } from '../features/auth/auth.api';
import { usePermissions } from '../features/auth/useMe';
import { useMyAvatar } from '../features/me/avatar.api';
import { EmailStatusBanner } from '../features/notifications/EmailStatusBanner';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { useTenantInfo } from '../features/tenant/useTenantInfo';
import { LogoMark } from '../shared/ui/brand';
import { Icon } from '../shared/ui/icon';
import { BuildingIcon, ListIcon, XIcon } from '../shared/ui/icons';
import { cn } from '../shared/utils/cn';
import { useMediaQuery } from '../shared/utils/useMediaQuery';
import { useCapabilities } from './capabilities';
import { hostKind } from './host';
import { Breadcrumbs } from './shell/Breadcrumbs';
import { ProfileMenu } from './shell/ProfileMenu';

const Navigation = lazy(() =>
  import('./shell/Navigation').then((m) => ({ default: m.Navigation })),
);

/** The collapsed sidebar is a per-person convenience in localStorage (which can be unavailable or throw). */
function useRail(userId: string | undefined): [boolean, () => void] {
  const key = `lms-rail:${userId ?? ''}`;
  const read = () => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  };
  const [rail, setRail] = useState(read);
  const toggle = () => {
    const next = !rail;
    setRail(next);
    try {
      if (next) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {
      // storage unavailable: the choice lasts for this page view
    }
  };
  return [rail, toggle];
}

/** The signed-in frame: the sidebar (a drawer on small screens), a slim top bar, and the page. */
export function AppShell() {
  const { me, has } = usePermissions();
  const info = useTenantInfo();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const platform = hostKind === 'admin';
  const wide = useMediaQuery('(min-width: 1024px)');
  const [rail, toggleRail] = useRail(me?.user.id);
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
    roleLabel,
  };

  return (
    <div className="app-shell min-h-screen lg:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:p-3 focus:font-semibold focus:shadow-pop"
      >
        Skip to content
      </a>
      {wide ? (
        <aside
          aria-label="Sidebar"
          className={cn(
            'shell-chrome sticky top-0 z-30 h-screen shrink-0 border-r border-border bg-surface',
            rail ? 'w-[4.25rem]' : 'w-64',
          )}
        >
          <Suspense fallback={null}>
            <Navigation {...sidebar} rail={rail} onToggleRail={toggleRail} />
          </Suspense>
        </aside>
      ) : (
        // the native dialog gives the drawer its focus trap, Escape and the backdrop
        // biome-ignore lint/a11y/useKeyWithClickEvents: <dialog> handles the keyboard itself
        <dialog
          ref={dialog}
          aria-label="Menu"
          onClose={() => setDrawer(false)}
          onClick={(e) => {
            if (e.target === dialog.current) setDrawer(false);
          }}
          className="shell-chrome m-0 h-dvh max-h-dvh w-[min(19rem,calc(100vw-3rem))] border-r border-border bg-surface p-0 text-foreground shadow-pop"
        >
          {open && (
            <div className="relative h-full">
              <Suspense fallback={null}>
                <Navigation {...sidebar} rail={false} onNavigate={() => setDrawer(false)} />
              </Suspense>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setDrawer(false)}
                className="absolute right-2 top-2.5 flex min-h-11 min-w-11 items-center justify-center rounded-md bg-surface hover:bg-muted"
              >
                <Icon icon={XIcon} />
              </button>
            </div>
          )}
        </dialog>
      )}

      <div className="app-shell-body flex min-w-0 flex-1 flex-col">
        <header className="shell-chrome sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-surface px-3 sm:gap-3 sm:px-6 lg:h-16">
          {!wide && (
            <>
              <button
                type="button"
                aria-label="Open menu"
                aria-expanded={drawer}
                onClick={() => setDrawer(true)}
                className="-ml-1 flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-muted"
              >
                <Icon icon={ListIcon} size="lg" />
              </button>
              {platform && <LogoMark label className="h-8 w-8" />}
            </>
          )}
          {!platform && (
            <span
              title={title}
              className="hidden max-w-[16rem] shrink-0 items-center gap-2 rounded-lg bg-primary-soft px-3 py-1.5 text-sm font-semibold sm:flex"
            >
              <Icon icon={BuildingIcon} size="sm" className="text-primary" />
              <span className="truncate">{title}</span>
            </span>
          )}
          <Breadcrumbs canBrowse={platform || has('course.read')} />
          <NotificationBell platform={platform} />
          <ProfileMenu
            name={me?.user.displayName ?? 'Account'}
            email={me?.user.email ?? ''}
            roleLabel={roleLabel}
            platform={platform}
            photo={myAvatar.data?.url}
            onSignOut={() => void signOut()}
          />
        </header>
        <div className="shell-chrome">
          <EmailStatusBanner canManage={has('email.suppression.manage')} />
        </div>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:py-8"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
