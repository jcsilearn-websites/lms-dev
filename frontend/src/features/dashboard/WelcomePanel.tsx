import type { ReactNode } from 'react';
import { initialsOf } from '../../app/shell/ProfileMenu';

/**
 * The first panel of a home page: who this is, in which role, and the one action they most likely came for.
 * The portrait is the person's initials (the product holds no photographs of people).
 */
export function WelcomePanel({
  name,
  greeting,
  pill,
  lines,
  action,
  aside,
}: {
  name: string;
  greeting: string;
  /** a short status pill (e.g. "Learner", "Teaching staff") */
  pill?: ReactNode;
  /** muted lines under the greeting: department, registration number, college */
  lines: ReactNode[];
  /** the one main action of the page (a Button variant="accent" or a link made like one) */
  action?: ReactNode;
  /** a card on the right (next milestone, college figures) */
  aside?: ReactNode;
}) {
  return (
    <header className="card flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 items-center gap-4">
        <span
          aria-hidden="true"
          className="hidden h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-navy font-display text-xl font-bold text-white sm:flex"
        >
          {initialsOf(name)}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-2xl font-bold sm:text-[1.75rem]">{greeting}</h1>
            {pill}
          </div>
          {lines.map((l, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static lines of one header
            <p key={n} className="mt-1 text-sm text-muted-foreground">
              {l}
            </p>
          ))}
          {action && <div className="mt-3 flex flex-wrap gap-2">{action}</div>}
        </div>
      </div>
      {aside && <div className="lg:max-w-sm lg:shrink-0">{aside}</div>}
    </header>
  );
}

/** "Good morning" / afternoon / evening by the viewer's clock (the greeting only; every data day is the college's). */
export function greetingFor(name: string, now = new Date()): string {
  const h = now.getHours(); // date-ok: a greeting by the viewer's wall clock, not a data day
  const part = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${name}`;
}
