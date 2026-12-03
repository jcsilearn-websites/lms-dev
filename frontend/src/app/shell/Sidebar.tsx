import type { OfferingDto } from '@lms/backend/contracts';
import { Link } from '@tanstack/react-router';
import { type FocusEvent, type MouseEvent, useEffect, useId, useRef, useState } from 'react';
import { CollegeMark, NavyLogo, NavyMark, PoweredBy, ProductMark } from '../../shared/ui/brand';
import { Icon } from '../../shared/ui/icon';
import * as i from '../../shared/ui/icons';
import { cn } from '../../shared/utils/cn';
import { getThemePref, setThemePref, type ThemePref } from '../theme';
import { activeEntry, type NavGroup } from './nav';

const THEMES: { pref: ThemePref; label: string; icon: string }[] = [
  { pref: 'system', label: 'System', icon: i.MonitorIcon },
  { pref: 'light', label: 'Light', icon: i.SunIcon },
  { pref: 'dark', label: 'Dark', icon: i.MoonIcon },
];

const row = 'flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm lg:min-h-10';

export interface SidebarProps {
  groups: NavGroup[];
  pathname: string;
  /** the college (or the platform) this is */
  title: string;
  platform: boolean;
  user: { displayName: string; email: string } | undefined;
  /** the caller's own courses (not shown on the platform host) */
  courses: OfferingDto[];
  /** icons only (wide screens) */
  rail: boolean;
  onToggleRail?: () => void;
  /** called when a link was chosen (the drawer closes) */
  onNavigate?: () => void;
  onSignOut: () => void;
}

/** In the rail a name appears next to the icon under the pointer or the focus (one tooltip, placed through the CSSOM). */
function useRailTooltip(rail: boolean) {
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const show = (text: string) => (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
    if (!rail) return;
    const box = e.currentTarget.getBoundingClientRect();
    setTip({ text, top: box.top + box.height / 2, left: box.right + 8 });
  };
  const hide = () => setTip(null);
  const bind = (text: string) => ({
    onMouseEnter: show(text),
    onMouseLeave: hide,
    onFocus: show(text),
    onBlur: hide,
  });
  const node = rail && tip && (
    <span
      aria-hidden="true"
      style={{ top: tip.top, left: tip.left }}
      className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-foreground px-2.5 py-1 text-xs font-semibold text-background shadow-pop"
    >
      {tip.text}
    </span>
  );
  return { bind, node, hide };
}

function ThemeSwitch({ rail }: { rail: boolean }) {
  const [pref, setPref] = useState<ThemePref>(getThemePref());
  const choose = (p: ThemePref) => {
    setThemePref(p);
    setPref(p);
  };
  if (rail) {
    const at = THEMES.findIndex((t) => t.pref === pref);
    const now = THEMES[at] ?? THEMES[0];
    const next = THEMES[(at + 1) % THEMES.length] ?? THEMES[0];
    if (!now || !next) return null;
    return (
      <button
        type="button"
        aria-label={`Theme: ${now.label}. Switch to ${next.label}`}
        title={`Theme: ${now.label}`}
        onClick={() => choose(next.pref)}
        className={cn(row, 'justify-center px-0 hover:bg-muted')}
      >
        <Icon icon={now.icon} />
      </button>
    );
  }
  return (
    <fieldset>
      <legend className="sr-only">Theme</legend>
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {THEMES.map((t) => (
          <button
            key={t.pref}
            type="button"
            aria-pressed={pref === t.pref}
            onClick={() => choose(t.pref)}
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-md text-xs font-semibold text-muted-foreground aria-pressed:bg-surface aria-pressed:text-foreground aria-pressed:shadow-card"
          >
            <Icon icon={t.icon} size="sm" />
            {t.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function UserMenu({
  user,
  platform,
  rail,
  onNavigate,
  bind,
}: {
  user: SidebarProps['user'];
  platform: boolean;
  rail: boolean;
  onNavigate: (() => void) | undefined;
  bind: ReturnType<typeof useRailTooltip>['bind'];
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const name = user?.displayName ?? 'Account';

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const links = [
    ...(platform
      ? []
      : [
          { to: '/me', label: 'My profile', icon: i.UserCircleIcon },
          { to: '/me/notifications', label: 'My notification settings', icon: i.BellIcon },
          { to: '/me/data', label: 'My data', icon: i.DownloadSimpleIcon },
        ]),
    { to: '/me/security', label: 'Sign-in security', icon: i.KeyIcon },
  ];

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        {...bind(name)}
        className={cn(row, 'min-h-12 hover:bg-muted lg:min-h-12', rail && 'justify-center px-0')}
      >
        {/* the name of the button is what it shows, with "Account:" in front (WCAG 2.5.3) */}
        <span className="sr-only">Account: {rail ? `${name} ${user?.email ?? ''}` : ''}</span>
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary-line bg-primary-soft text-xs font-bold"
        >
          {name
            .replace(/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i, '')
            .charAt(0)
            .toUpperCase()}
        </span>
        {!rail && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{name}</span>
              <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
            </span>
            <Icon icon={i.CaretUpDownIcon} size="sm" className="text-muted-foreground" />
          </>
        )}
      </button>
      {open && (
        <ul
          id={id}
          className={cn(
            'rise-in absolute bottom-full z-50 mb-1 w-60 rounded-lg border border-border bg-surface p-1 shadow-pop',
            rail ? 'left-0' : 'left-0 right-0 w-auto',
          )}
        >
          {links.map((l) => (
            <li key={l.to}>
              <Link
                to={l.to as '/'}
                onClick={() => {
                  setOpen(false);
                  onNavigate?.();
                }}
                className={cn(row, 'hover:bg-muted')}
              >
                <Icon icon={l.icon} size="sm" />
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The caller's courses, folded away until asked for (remembered while the app is open). */
function MyCourses({
  courses,
  pathname,
  onNavigate,
}: {
  courses: OfferingDto[];
  pathname: string;
  onNavigate: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (courses.length === 0) return null;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={cn(row, 'font-medium hover:bg-muted')}
      >
        <Icon icon={i.BooksIcon} />
        <span className="flex-1">My courses ({courses.length})</span>
        <Icon icon={open ? i.CaretDownIcon : i.CaretRightIcon} size="sm" />
      </button>
      {open && (
        <ul id={id} className="ml-5 space-y-0.5 border-l border-border pl-2">
          {courses.slice(0, 12).map((c) => (
            <li key={c.id}>
              <Link
                to={`/offerings/${c.id}` as '/'}
                onClick={onNavigate}
                aria-current={pathname.startsWith(`/offerings/${c.id}`) ? 'page' : undefined}
                className={cn(
                  row,
                  'min-h-11 py-1.5 hover:bg-muted aria-[current=page]:bg-primary-soft aria-[current=page]:font-semibold',
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate">{c.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {c.courseCode}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Sidebar(p: SidebarProps) {
  const { rail, platform, title } = p;
  const tip = useRailTooltip(rail);
  const current = activeEntry(p.groups, p.pathname);
  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div
        className={cn(
          'flex h-14 shrink-0 items-center border-b border-border px-3 lg:h-16',
          rail && 'justify-center px-0',
        )}
      >
        {rail ? <NavyMark className="h-9 w-9" /> : <NavyLogo className="h-7" />}
        {platform && <span className="sr-only">{title}</span>}
      </div>
      {!platform && (
        <div
          className={cn(
            'flex shrink-0 items-center gap-3 border-b border-border px-3 py-2.5',
            rail && 'justify-center px-0',
          )}
        >
          <CollegeMark name={title} className="ring-1 ring-white/50" />
          <p
            className={cn(
              'line-clamp-2 min-w-0 font-display text-sm font-bold leading-tight',
              rail && 'sr-only',
            )}
            title={title}
          >
            {title}
          </p>
        </div>
      )}

      <nav
        aria-label="Main"
        className="min-h-0 flex-1 overflow-y-auto px-2 py-3"
        onScroll={tip.hide}
      >
        {p.groups.map((g, n) => (
          <div key={g.heading ?? 'top'} className={n > 0 ? 'mt-4' : undefined}>
            {g.heading && (
              <p
                className={cn(
                  'mb-1 px-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground',
                  rail && 'sr-only',
                )}
              >
                {g.heading}
              </p>
            )}
            {rail && n > 0 && <hr className="mx-2 mb-2 border-border" />}
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const on = item.to === current;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to as '/'}
                      onClick={p.onNavigate}
                      activeOptions={{ exact: true }}
                      aria-current={on ? 'page' : undefined}
                      {...tip.bind(item.label)}
                      className={cn(
                        row,
                        'relative font-medium hover:bg-muted',
                        on &&
                          "bg-primary-soft font-semibold before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-accent before:content-[''] hover:bg-primary-soft",
                        rail && 'justify-center px-0',
                      )}
                    >
                      <Icon
                        icon={on ? item.active : item.icon}
                        className={on ? 'text-accent' : 'text-muted-foreground'}
                      />
                      <span className={rail ? 'sr-only' : 'truncate'}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {n === 0 && !platform && !rail && (
              <MyCourses courses={p.courses} pathname={p.pathname} onNavigate={p.onNavigate} />
            )}
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-1 border-t border-border p-2">
        <UserMenu
          user={p.user}
          platform={platform}
          rail={rail}
          onNavigate={p.onNavigate}
          bind={tip.bind}
        />
        <ThemeSwitch rail={rail} />
        <div className={cn('flex gap-1', rail && 'flex-col')}>
          <button
            type="button"
            onClick={p.onSignOut}
            {...tip.bind('Sign out')}
            className={cn(row, 'font-medium hover:bg-muted', rail && 'justify-center px-0')}
          >
            <Icon icon={i.SignOutIcon} />
            <span className={rail ? 'sr-only' : undefined}>Sign out</span>
          </button>
          {p.onToggleRail && (
            <button
              type="button"
              onClick={p.onToggleRail}
              aria-pressed={rail}
              aria-label="Collapse the sidebar"
              {...tip.bind(rail ? 'Expand the sidebar' : 'Collapse the sidebar')}
              className="flex min-h-10 min-w-10 items-center justify-center rounded-md hover:bg-muted"
            >
              <Icon icon={i.SidebarSimpleIcon} />
            </button>
          )}
        </div>
        {!platform && !rail && <PoweredBy className="pb-1 pt-1" />}
        {!platform && rail && (
          <p className="flex justify-center pb-1" title="powered by JCS iLearn">
            <ProductMark className="h-5 w-5" />
            <span className="sr-only">powered by JCS iLearn</span>
          </p>
        )}
      </div>
      {tip.node}
    </div>
  );
}
