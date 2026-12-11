import type { OfferingDto } from '@lms/backend/contracts';
import { Link } from '@tanstack/react-router';
import { type FocusEvent, type MouseEvent, useId, useState } from 'react';
import { Logo, LogoMark } from '../../shared/ui/brand';
import { Icon } from '../../shared/ui/icon';
import * as i from '../../shared/ui/icons';
import { cn } from '../../shared/utils/cn';
import { activeEntry, type NavGroup } from './nav';

const row = 'flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm lg:min-h-10';

export interface SidebarProps {
  groups: NavGroup[];
  pathname: string;
  /** the college (or the platform) this is */
  title: string;
  platform: boolean;
  /** the role line at the foot ("Learner", "Institution administrator", ...) */
  roleLabel: string;
  /** the caller's own courses (not shown on the platform host) */
  courses: OfferingDto[];
  /** icons only (wide screens) */
  rail: boolean;
  onToggleRail?: () => void;
  /** called when a link was chosen (the drawer closes) */
  onNavigate?: () => void;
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
  const label = courses.every((c) => c.myParticipation !== 'learner') ? 'My classes' : 'My courses';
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
        <span className="flex-1">
          {label} ({courses.length})
        </span>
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
  const toggle = p.onToggleRail && (
    <button
      type="button"
      onClick={p.onToggleRail}
      aria-pressed={rail}
      aria-label="Collapse the sidebar"
      {...tip.bind(rail ? 'Expand the sidebar' : 'Collapse the sidebar')}
      className="ml-auto flex min-h-10 min-w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
    >
      <Icon icon={rail ? i.CaretRightIcon : i.CaretLeftIcon} size="sm" />
    </button>
  );
  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div
        className={cn(
          'flex h-14 shrink-0 items-center border-b border-border px-3 lg:h-16',
          rail && 'justify-center px-0',
        )}
      >
        {rail ? <LogoMark label className="h-7 w-7" /> : <Logo small className="h-7" />}
        {platform && <span className="sr-only">{title}</span>}
        {!rail && toggle}
      </div>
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

      <div className="shrink-0 border-t border-border p-2">
        <div className={cn('flex items-center gap-1', rail && 'flex-col')}>
          <p
            className={cn(
              'flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2',
              rail && 'justify-center px-0',
            )}
            title={`Current role: ${p.roleLabel}`}
          >
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-success" />
            <span className={cn('min-w-0', rail && 'sr-only')}>
              <span className="block text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
                Current role
              </span>
              <span className="block truncate text-sm font-semibold">{p.roleLabel}</span>
            </span>
          </p>
          {rail && toggle}
        </div>
      </div>
      {tip.node}
    </div>
  );
}
