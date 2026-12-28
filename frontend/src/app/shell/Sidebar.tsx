import type { OfferingDto } from '@lms/backend/contracts';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { Icon } from '../../shared/ui/icon';
import { CaretDownIcon, CaretRightIcon } from '../../shared/ui/icons';
import { cn } from '../../shared/utils/cn';
import { activeEntry, type NavGroup } from './nav';

const row =
  'flex min-h-11 w-full items-center gap-2 px-5 text-left text-[0.90625rem] text-ink-2 hover:text-foreground hover:underline min-[900px]:min-h-9';
const current = 'bg-blue-100 font-semibold text-navy-deep';

export interface SidebarProps {
  groups: NavGroup[];
  pathname: string;
  /** the college (or the platform) this is */
  title: string;
  platform: boolean;
  /** the caller's own courses (not shown on the platform host) */
  courses: OfferingDto[];
  /** called when a link was chosen (the drawer closes) */
  onNavigate?: () => void;
}

/** The amber square before the current entry; an empty one keeps the others aligned. */
function Marker({ on }: { on: boolean }) {
  return <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0', on && 'bg-accent')} />;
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
        className={row}
      >
        <Marker on={false} />
        <span className="flex-1">
          {label} ({courses.length})
        </span>
        <Icon icon={open ? CaretDownIcon : CaretRightIcon} size="xs" />
      </button>
      {open && (
        <ul id={id}>
          {courses.slice(0, 12).map((c) => {
            const on = pathname.startsWith(`/offerings/${c.id}`);
            return (
              <li key={c.id}>
                <Link
                  to={`/offerings/${c.id}` as '/'}
                  onClick={onNavigate}
                  aria-current={on ? 'page' : undefined}
                  className={cn(row, 'py-1.5 pl-9', on && current)}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{c.title}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {c.courseCode}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function Sidebar(p: SidebarProps) {
  const active = activeEntry(p.groups, p.pathname);
  return (
    <nav aria-label="Main" className="h-full overflow-y-auto bg-surface py-4">
      {p.platform && <span className="sr-only">{p.title}</span>}
      {p.groups.map((g, n) => (
        <div key={g.heading ?? 'top'} className={n > 0 ? 'mt-4' : undefined}>
          {g.heading && <p className="caps mb-1 px-5">{g.heading}</p>}
          <ul>
            {g.items.map((item) => {
              const on = item.to === active;
              return (
                <li key={item.to}>
                  <Link
                    to={item.to as '/'}
                    onClick={p.onNavigate}
                    activeOptions={{ exact: true }}
                    aria-current={on ? 'page' : undefined}
                    className={cn(row, on && current)}
                  >
                    <Marker on={on} />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {n === 0 && !p.platform && (
            <MyCourses courses={p.courses} pathname={p.pathname} onNavigate={p.onNavigate} />
          )}
        </div>
      ))}
    </nav>
  );
}
