import type { ReactNode } from 'react';
import { Avatar, type AvatarVariant } from '../../shared/ui/avatar';

/**
 * The first panel of a home page: who this is, in which role, and the one action they most likely came for.
 * The portrait is the person's photo, or the default figure.
 */
export function WelcomePanel({
  name,
  photo,
  variant = 'learner',
  greeting,
  pill,
  lines,
  action,
  aside,
}: {
  name: string;
  photo?: string | null | undefined;
  variant?: AvatarVariant;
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
        <Avatar
          name={name}
          src={photo}
          variant={variant}
          size={64}
          decorative
          className="hidden sm:inline-block"
        />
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

/** The heading of the home page. The sign-in tests and the E2E helper wait for it, so its words stay "Welcome, <name>". */
export const greetingFor = (name: string): string => `Welcome, ${name}`;
