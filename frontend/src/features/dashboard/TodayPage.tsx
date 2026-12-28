import type {
  LearnerDashboard,
  MyProgramDetail,
  MyPrograms,
  OfferingDto,
} from '@lms/backend/contracts';
import { type UseQueryResult, useQueries, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { type Column, DataTable } from '../../shared/ui/data-table';
import {
  type Figure,
  FiguresStrip,
  SectionHeading,
  SegmentedStageBar,
} from '../../shared/ui/record';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states';
import { analyticsKeys, formatCollegeTime, getLearnerDashboard } from '../analytics/analytics.api';
import { usePermissions } from '../auth/useMe';
import {
  learningKeys,
  myBoards,
  myProgram,
  myPrograms,
  myRecommendations,
  myRewards,
  mySkills,
} from '../learning/learning.api';
import { exactPercent, lockWords } from '../learning/words';
import { getOwnProfile, profileKeys } from '../me/profile.api';
import { getMyOfferingsProgress, progressKeys } from '../progress/progress.api';
import { MyCourses, ResumeCard } from './HomeCourses';
import { LatestNotifications } from './LatestNotifications';
import { dayWords, TodayHeader } from './TodayHeader';

// The learner's home: today's date, four figures, what is due, the programs, and the week. Private to the learner.

type Entry = LearnerDashboard['upcoming'][number];

const KIND: Record<string, string> = {
  assignment_due: 'Due',
  assessment_closes: 'Closes',
  assessment_opens: 'Opens',
  item_available: 'Available',
};

const collegeDay = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso));

/** True a moment after `ready`, once the page has been painted: what is secondary is asked for then, not in the way of it. */
function useAfterPaint(ready: boolean): boolean {
  const [later, setLater] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setLater(true), 300);
    return () => clearTimeout(t);
  }, [ready]);
  return later;
}

export function TodayPage({ courses }: { courses: UseQueryResult<{ items: OfferingDto[] }> }) {
  const { has } = usePermissions();
  const dash = useQuery({
    queryKey: analyticsKeys.learner,
    queryFn: ({ signal }) => getLearnerDashboard(signal),
    staleTime: 60_000,
  });
  const progress = useQuery({
    queryKey: progressKeys.me,
    queryFn: ({ signal }) => getMyOfferingsProgress(signal),
    staleTime: 30_000,
  });
  const profileQ = useQuery({
    queryKey: profileKeys.own,
    queryFn: ({ signal }) => getOwnProfile(signal),
    enabled: has('profile.read_own'),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const profile = profileQ.error instanceof ApiError ? undefined : profileQ.data?.profile;
  const programs = useQuery({
    queryKey: learningKeys.programs,
    queryFn: ({ signal }) => myPrograms(signal),
    staleTime: 60_000,
  });
  const resume = progress.data?.resume ?? null;
  // everything under the figures appears in ONE step: a section that arrived later would push the ones below it
  const ready = !dash.isPending && !programs.isPending && !progress.isPending && !courses.isPending;
  const later = useAfterPaint(ready);
  const d = dash.data;
  const place = [profile?.batchLabel, profile?.sectionCode].filter(Boolean).join(' · ');

  return (
    <div className="space-y-7" data-testid={d ? 'learner-dashboard' : undefined}>
      <TodayHeader today={d?.today} place={place} />
      <Figures dash={dash} programs={programs.data} later={later} />
      {!ready ? (
        <div role="status" aria-label="Loading your dashboard" className="space-y-3">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-[30rem] w-full" />
        </div>
      ) : (
        <div className="grid items-start gap-7 lg:grid-cols-3">
          <div className="min-w-0 space-y-7 lg:col-span-2">
            {dash.isError ? (
              <ErrorState
                title="Could not load your dashboard"
                error={dash.error}
                onRetry={() => void dash.refetch()}
              />
            ) : (
              d && <WorkDue d={d} />
            )}
            <Programs list={programs} later={later} />
            {resume && <ResumeCard resume={resume} />}
            <div className="offscreen-lazy">
              <MyCourses courses={courses} progress={progress} />
            </div>
          </div>
          <div className="min-w-0 space-y-7">
            <LatestNotifications title="Notices" />
            {d && <Week d={d} />}
            {later && <Suggested programId={programs.data?.items[0]?.programId} />}
          </div>
        </div>
      )}
    </div>
  );
}

function Figures({
  dash,
  programs,
  later,
}: {
  dash: UseQueryResult<LearnerDashboard>;
  programs: MyPrograms | undefined;
  later: boolean;
}) {
  const programId = programs?.items[0]?.programId;
  const rewards = useQuery({
    queryKey: learningKeys.rewards,
    queryFn: ({ signal }) => myRewards(signal),
    enabled: later,
    staleTime: 60_000,
  });
  const boards = useQuery({
    queryKey: learningKeys.boards,
    queryFn: ({ signal }) => myBoards(signal),
    enabled: later,
    staleTime: 60_000,
  });
  const skills = useQuery({
    queryKey: learningKeys.skills(programId ?? ''),
    queryFn: ({ signal }) => mySkills(programId ?? '', signal),
    enabled: later && programId !== undefined,
    staleTime: 60_000,
  });
  const board = boards.data?.boards.find((b) => b.kind === 'batch') ?? boards.data?.boards[0];
  const rated = (skills.data?.skills ?? [])
    .map((s) => ({ name: s.name, percent: exactPercent(s.num, s.den) }))
    .filter((s): s is { name: string; percent: number } => s.percent !== null);
  const average = rated.length
    ? Math.round(rated.reduce((n, s) => n + s.percent, 0) / rated.length)
    : null;
  const weakest = [...rated].sort((a, b) => a.percent - b.percent)[0];
  const figures: Figure[] = [
    {
      label: 'Streak',
      value: dash.isError ? null : dash.data?.streak,
      hint: 'days in a row, only you can see this',
    },
    {
      label: 'XP this week',
      value: boards.isPending ? undefined : (board?.week?.xp ?? null),
      hint: board?.week ? `rank ${board.week.rank} in ${board.title}` : 'no rank this week',
    },
    {
      label: 'Skill average',
      value:
        programs === undefined || (programId !== undefined && skills.isPending)
          ? undefined
          : average === null
            ? null
            : `${average}%`,
      hint: weakest ? `weakest: ${weakest.name} ${weakest.percent}%` : 'no scored work yet',
    },
    {
      label: 'Certificates',
      value: rewards.isPending ? undefined : (rewards.data?.certificates ?? null),
      hint: 'earned',
    },
  ];
  return <FiguresStrip label="Your numbers" figures={figures} />;
}

function itemLink(e: Entry, text: string, className: string) {
  return (
    <Link to={`/offerings/${e.offeringId}/items/${e.itemId}` as '/'} className={className}>
      {text}
    </Link>
  );
}

const LINK = 'inline-flex min-h-11 items-center text-link underline md:min-h-0';

function WorkDue({ d }: { d: LearnerDashboard }) {
  const firstToday = d.upcoming.find((e) => collegeDay(e.at, d.timeZone) === d.today);
  const columns: Column<Entry>[] = [
    {
      header: 'Item',
      cell: (e) => (
        <>
          {itemLink(e, e.title, `${LINK} font-semibold`)}
          <span className="block text-[0.8125rem] text-muted-foreground">{KIND[e.kind] ?? ''}</span>
        </>
      ),
    },
    { header: 'When', mono: true, cell: (e) => formatCollegeTime(e.at, d.timeZone) },
    { header: 'Course', cell: (e) => e.offeringTitle },
  ];
  return (
    <div className="space-y-7">
      <section aria-labelledby="upcoming">
        <SectionHeading id="upcoming">Work due</SectionHeading>
        {d.upcoming.length === 0 ? (
          <EmptyState
            title="Nothing is due soon"
            description="Deadlines, quizzes and new lessons of your courses show up here."
          />
        ) : (
          <DataTable
            caption="Coming up in the next 14 days"
            columns={columns}
            rows={d.upcoming}
            rowKey={(e) => `${e.kind}-${e.itemId}`}
            highlight={(e) => e === firstToday}
          />
        )}
        <p className="mt-1.5 text-xs text-muted-foreground">
          The next 14 days. Times are in the college time zone ({d.timeZone}).
        </p>
      </section>
      {d.released.length > 0 && (
        <section aria-labelledby="released">
          <SectionHeading id="released">Recently released grades</SectionHeading>
          <ul className="card px-4">
            {d.released.map((e) => (
              <li
                key={`${e.kind}-${e.itemId}`}
                className="border-b border-rule-soft py-2.5 last:border-0"
              >
                {itemLink(e, e.title, `${LINK} font-semibold`)}
                <span className="block text-[0.8125rem] text-muted-foreground">
                  {e.offeringTitle} · {formatCollegeTime(e.at, d.timeZone)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** One program: where the learner stands, stage by stage. */
function stagesOf(detail: MyProgramDetail) {
  const stages = detail.stages.map((s) => {
    const items = s.courses.flatMap((c) => c.items).filter((i) => i.required);
    const done = items.filter((i) => i.status === 'completed').length;
    return { title: s.title, items, share: items.length === 0 ? 0 : done / items.length };
  });
  const at = stages.findIndex((s) => s.share < 1);
  const current = stages[at === -1 ? stages.length - 1 : at];
  const next = current?.items.find((i) => i.status !== 'completed');
  return {
    parts: stages.map((s) => s.share),
    line: current
      ? `Stage ${(at === -1 ? stages.length - 1 : at) + 1} of ${stages.length}: ${current.title}`
      : '',
    lock: next?.lock ? lockWords(next.lock) : null,
  };
}

function Programs({ list, later }: { list: UseQueryResult<MyPrograms>; later: boolean }) {
  const items = list.data?.items ?? [];
  const details = useQueries({
    queries: items.map((p) => ({
      queryKey: learningKeys.program(p.programId),
      queryFn: ({ signal }: { signal: AbortSignal }) => myProgram(p.programId, signal),
      enabled: later,
      staleTime: 60_000,
    })),
  });
  if (list.isError)
    return (
      <ErrorState
        title="Could not load your programs"
        error={list.error}
        onRetry={() => void list.refetch()}
      />
    );
  if (items.length === 0) return null; // a learner in no training program has no section here
  return (
    <section aria-labelledby="programs">
      <SectionHeading id="programs">Programs</SectionHeading>
      <ul className="card px-4">
        {items.map((p, n) => {
          const detail = details[n]?.data;
          const s = detail ? stagesOf(detail) : null;
          return (
            <li key={p.programId} className="border-b border-rule-soft py-3 last:border-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link
                  to={`/learn/programs/${p.programId}` as '/'}
                  className={`${LINK} font-semibold`}
                >
                  {p.title}
                </Link>
                <span className="font-mono text-[0.8125rem] text-muted-foreground">
                  {p.done} of {p.total} items done
                </span>
              </div>
              {s ? (
                <>
                  <p className="mb-2 text-[0.8125rem] text-muted-foreground">{s.line}</p>
                  <SegmentedStageBar label={`Stages of ${p.title}`} parts={s.parts} />
                  {s.lock && <p className="mt-1.5 text-[0.8125rem] text-amber-ink">{s.lock}</p>}
                </>
              ) : (
                <Skeleton className="mt-2 h-10 w-full" />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The seven days of this week (Monday to Sunday): a filled square is a day the learner was active. */
function Week({ d }: { d: LearnerDashboard }) {
  const active = d.week.filter((w) => w.active).length;
  return (
    <section aria-labelledby="week">
      <SectionHeading id="week">This week</SectionHeading>
      <p className="mb-2.5 text-sm text-muted-foreground">
        {active === 0 ? 'No activity yet this week.' : `Active on ${active} of 7 days this week.`}
        {d.streak >= 2 ? ` A streak of ${d.streak} days in a row.` : ''} Only you can see this.
      </p>
      <ol className="grid grid-cols-7 gap-1" aria-label="Days of this week">
        {d.week.map((w) => (
          <li
            key={w.date}
            className={`border py-2 text-center text-xs ${w.active ? 'border-navy bg-navy text-on-navy-soft' : 'border-border text-muted-foreground'} ${w.date === d.today ? 'border-2 border-accent font-semibold' : ''}`}
          >
            <span>{dayWords(w.date, { weekday: 'short' })}</span>
            <span className="sr-only">
              {w.active ? ', active' : ', no activity'}
              {w.date === d.today ? ', today' : ''}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Suggested({ programId }: { programId: string | undefined }) {
  const q = useQuery({
    queryKey: learningKeys.recommendations(programId ?? ''),
    queryFn: ({ signal }) => myRecommendations(programId ?? '', signal),
    enabled: programId !== undefined,
    staleTime: 60_000,
  });
  const items = q.data?.items.slice(0, 3) ?? [];
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="suggested">
      <SectionHeading id="suggested">Suggested next</SectionHeading>
      <ul className="card px-4">
        {items.map((i) => (
          <li key={i.itemId} className="border-b border-rule-soft py-2.5 last:border-0">
            {i.locked ? (
              <span className="font-semibold">{i.title}</span>
            ) : (
              <Link
                to={`/offerings/${i.offeringId}/items/${i.itemId}` as '/'}
                className={`${LINK} font-semibold`}
              >
                {i.title}
              </Link>
            )}
            <span className="block text-[0.8125rem] text-muted-foreground">
              {i.reason}
              {i.locked ? ' (not open yet)' : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
