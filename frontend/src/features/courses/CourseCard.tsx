import type { OfferingDto } from '@lms/backend/contracts';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Badge } from '../../shared/ui/layout';
import { CourseCover } from './CourseCover';

const ROLE = { instructor: 'Instructor', assistant: 'Assistant', learner: 'Learner' } as const;

/** What a card says about the state of an offering, and in which colour (the status vocabulary: blue = published, grey = closed). */
const STATE = {
  draft: { label: 'Draft', tone: 'warning' },
  published: { label: 'Published', tone: 'info' },
  archived: { label: 'Archived', tone: 'neutral' },
} as const;

/**
 * One offering as a card: a cover drawn from the code, the code, the title, the term, the person's part and any extra facts
 * (`children`, such as a progress bar). The whole card is one link, so a keyboard user tabs to it once.
 */
export function CourseCard({
  o,
  action,
  children,
}: {
  o: OfferingDto;
  /** the words of the call to action ("Open", "Continue", "Review") */
  action: string;
  children?: ReactNode;
}) {
  const state = STATE[o.status];
  return (
    <li>
      <Link
        to={`/offerings/${o.id}` as '/'}
        className="card group flex h-full flex-col overflow-hidden p-0 transition-shadow hover:shadow-pop"
      >
        <div className="relative">
          <CourseCover code={o.courseCode} className="block h-28 w-full" />
          <span className="absolute left-3 top-3 rounded-md bg-white/95 px-2 py-0.5 text-xs font-bold tracking-wide text-[#14306b]">
            {o.courseCode}
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <span className="text-xs text-muted-foreground">
            {o.termName}
            {o.label ? ` · ${o.label}` : ''}
          </span>
          <span className="line-clamp-2 font-semibold leading-snug">{o.title}</span>
          <span className="flex flex-wrap gap-2">
            {o.myParticipation && <Badge>{ROLE[o.myParticipation]}</Badge>}
            <Badge tone={state.tone}>{state.label}</Badge>
          </span>
          {children}
          <span className="mt-auto pt-1 text-sm font-semibold text-primary group-hover:underline">
            {action}
          </span>
        </div>
      </Link>
    </li>
  );
}
