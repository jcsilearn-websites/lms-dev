import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Skeleton } from './states';

// The pieces of the "printed record" look that more than one page uses. The only gradient of the app lives here
// (the half-filled segment of a stage bar); test/design-guard.unit.test.ts holds that line.

/** A section of a record: a navy rule, a serif title and, where the sections are numbered, the number. */
export function SectionHeading({
  id,
  number,
  children,
  aside,
}: {
  id: string;
  number?: number | undefined;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-t-2 border-navy pt-2.5">
      <h2 id={id} className="flex items-baseline gap-2.5 text-[1.3125rem] text-navy-deep">
        {number !== undefined && (
          <span className="font-mono text-sm text-muted-foreground">{number}</span>
        )}
        {children}
      </h2>
      {aside && <div className="text-[0.8125rem] text-muted-foreground">{aside}</div>}
    </div>
  );
}

export interface Figure {
  label: string;
  /** undefined = still loading; null = there is none */
  value: ReactNode;
  hint?: string | undefined;
}

/** ONE bordered strip of four figures; two by two below 900 px. */
export function FiguresStrip({ label, figures }: { label: string; figures: Figure[] }) {
  return (
    <dl
      aria-label={label}
      className="grid grid-cols-2 gap-px border border-border bg-border min-[900px]:grid-cols-4"
    >
      {figures.map((f) => (
        <div key={f.label} className="min-w-0 bg-surface p-4">
          <dt className="caps">{f.label}</dt>
          <dd className="mt-1 break-words font-display text-[2rem] font-semibold leading-9 text-navy-deep">
            {f.value === undefined ? <Skeleton className="h-9 w-16" /> : (f.value ?? '—')}
          </dd>
          {f.hint && (
            <dd className="mt-1 min-h-10 text-[0.8125rem] text-muted-foreground">{f.hint}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/** How far through a program: one segment per stage, each filled by the share of its items that is done (0 to 1). */
export function SegmentedStageBar({ label, parts }: { label: string; parts: number[] }) {
  const done = parts.filter((p) => p >= 1).length;
  return (
    <div role="img" aria-label={`${label}: ${done} of ${parts.length} stages complete`}>
      <div className="flex gap-[3px]">
        {parts.map((p, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: stages in their fixed order
            key={i}
            className={cn('h-3 min-w-2 flex-1', p >= 1 ? 'bg-navy' : 'bg-stage-rest')}
            style={
              p > 0 && p < 1
                ? {
                    backgroundImage: `linear-gradient(to right, var(--navy) ${Math.round(p * 100)}%, transparent ${Math.round(p * 100)}%)`,
                  }
                : undefined
            }
          />
        ))}
      </div>
    </div>
  );
}

/** A score on ten ticks: navy, amber when below 60. The number beside it carries the meaning; the ticks only show it. */
export function ScaleBar({ percent }: { percent: number | null }) {
  const filled = percent === null ? 0 : Math.round(percent / 10);
  const low = percent !== null && percent < 60;
  return (
    <span aria-hidden="true" className="flex w-full max-w-[18.75rem] gap-0.5">
      {Array.from({ length: 10 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: ten fixed ticks
          key={i}
          className={cn(
            'h-2.5 min-w-1 flex-1',
            i < filled ? (low ? 'bg-accent' : 'bg-navy') : 'bg-stage-rest',
          )}
        />
      ))}
    </span>
  );
}

/** Ruled paper: the box a spoken answer is given in. */
export function RuledBox({ children }: { children: ReactNode }) {
  return (
    <div
      className="space-y-3 border border-input bg-surface p-3 leading-8 sm:p-4"
      style={{
        backgroundImage:
          'repeating-linear-gradient(to bottom, transparent 0 31px, var(--rule-soft) 31px 32px)',
      }}
    >
      {children}
    </div>
  );
}
