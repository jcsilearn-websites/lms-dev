import type { MyRewards, MySkills } from '@lms/backend/contracts';
import { useQueries, useQuery } from '@tanstack/react-query';
import { type Column, DataTable } from '../../shared/ui/data-table';
import { Icon } from '../../shared/ui/icon';
import { MedalIcon } from '../../shared/ui/icons';
import { PageHeader } from '../../shared/ui/layout';
import { FiguresStrip, ScaleBar, SectionHeading } from '../../shared/ui/record';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { CertificateTable } from './CertificatesPage';
import { Standing } from './LeaderboardsPage';
import { learningKeys, myPrograms, myRewards, mySkills } from './learning.api';
import { day, exactPercent } from './words';

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** What the streak needs of the learner today, in one sentence. */
function streakNote(r: MyRewards): string {
  if (!r.lastActiveDay) return 'Finish an item to start a streak.';
  if (r.currentStreak === 0) return 'Your streak has ended. Finish an item to start a new one.';
  const gap = daysBetween(r.lastActiveDay, r.today);
  if (gap <= 0) return `Today, ${day(r.today)}, already counts.`;
  if (gap === 1) return `Finish an item today, ${day(r.today)}, to keep it going.`;
  return 'You missed yesterday. Finish an item today and that day is forgiven.';
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The learner's record: figures, skills, badges, standing and certificates. */
export function AchievementsPage() {
  const q = useQuery({
    queryKey: learningKeys.rewards,
    queryFn: ({ signal }) => myRewards(signal),
  });
  return (
    <div className="max-w-[70rem] space-y-7">
      <PageHeader
        label="Learner record"
        title="Record of achievement"
        description={q.data ? `As of ${day(q.data.today)}.` : undefined}
      />
      {q.isPending ? (
        <ListSkeleton rows={3} label="Loading your achievements" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <Figures r={q.data} />
      )}
      <Skills />
      <div className="grid items-start gap-7 lg:grid-cols-2">
        <section aria-labelledby="badges" className="min-w-0">
          <SectionHeading id="badges" number={2}>
            Badges
          </SectionHeading>
          {q.data && <Badges r={q.data} />}
        </section>
        <section aria-labelledby="standing" className="min-w-0">
          <SectionHeading id="standing" number={3}>
            Standing
          </SectionHeading>
          <Standing />
        </section>
      </div>
      <section aria-labelledby="certificates">
        <SectionHeading id="certificates" number={4}>
          Certificates
        </SectionHeading>
        <CertificateTable />
      </section>
    </div>
  );
}

function Figures({ r }: { r: MyRewards }) {
  return (
    <div className="space-y-2">
      <FiguresStrip
        label="Your record in numbers"
        figures={[
          {
            label: 'XP',
            value: r.totalXp,
            hint: `${plural(r.itemsCompleted, 'item')} completed, ${plural(r.assessmentsPassed, 'quiz', 'quizzes')} passed`,
          },
          { label: 'Streak', value: plural(r.currentStreak, 'day'), hint: streakNote(r) },
          {
            label: 'Longest streak',
            value: plural(r.longestStreak, 'day'),
            hint: "Days follow your college's clock.",
          },
          { label: 'Certificates', value: r.certificates, hint: 'earned' },
        ]}
      />
      {r.forgivenDays.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Forgiven by the grace rule (one missed day a week):{' '}
          {r.forgivenDays.slice(0, 5).map(day).join(', ')}
        </p>
      )}
    </div>
  );
}

type Skill = MySkills['skills'][number] & { value: number | null };

const SKILL_COLUMNS: Column<Skill>[] = [
  { header: 'Skill', cell: (s) => <span className="font-semibold">{s.name}</span> },
  { header: 'Score', mono: true, cell: (s) => (s.value === null ? '—' : `${s.value}%`) },
  { header: 'Scale', className: 'md:w-[20rem]', cell: (s) => <ScaleBar percent={s.value} /> },
  {
    header: 'Note',
    cell: (s) =>
      s.value === null
        ? 'No scored work yet'
        : s.belowMinimum
          ? `Below the minimum of ${s.minPercent}%`
          : (s.level ?? ''),
  },
];

/** The skills of every program the learner is in, weakest first. Nothing for a learner in none. */
function Skills() {
  const programs = useQuery({
    queryKey: learningKeys.programs,
    queryFn: ({ signal }) => myPrograms(signal),
  });
  const items = programs.data?.items ?? [];
  const skills = useQueries({
    queries: items.map((p) => ({
      queryKey: learningKeys.skills(p.programId),
      queryFn: ({ signal }: { signal: AbortSignal }) => mySkills(p.programId, signal),
    })),
  });
  return (
    <section aria-labelledby="skills">
      <SectionHeading id="skills" number={1}>
        Skills
      </SectionHeading>
      {programs.isPending ? (
        <ListSkeleton rows={3} label="Loading your skills" />
      ) : programs.isError ? (
        <ErrorState error={programs.error} onRetry={() => void programs.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No skills to show"
          description="Skills are measured in training programs you are enrolled in."
        />
      ) : (
        <div className="space-y-4">
          {items.map((p, n) => {
            const q = skills[n];
            if (!q || q.isPending)
              return <ListSkeleton key={p.programId} rows={3} label="Loading your skills" />;
            if (q.isError)
              return (
                <ErrorState key={p.programId} error={q.error} onRetry={() => void q.refetch()} />
              );
            const rows = q.data.skills
              .map((s) => ({ ...s, value: exactPercent(s.num, s.den) }))
              .sort((a, b) => (a.value ?? 101) - (b.value ?? 101));
            return (
              <div key={p.programId}>
                {items.length > 1 && <h3 className="mb-2 text-base">{p.title}</h3>}
                {rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {p.title} does not measure skills.
                  </p>
                ) : (
                  <DataTable
                    caption={`Skills in ${p.title}, weakest first`}
                    columns={SKILL_COLUMNS}
                    rows={rows}
                    rowKey={(s) => s.skillId}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Badges({ r }: { r: MyRewards }) {
  if (r.badges.length === 0)
    return (
      <EmptyState
        icon={MedalIcon}
        title="No badge yet"
        description="Badges are given as you complete items and quizzes."
      />
    );
  return (
    <ul className="card divide-y divide-rule-soft">
      {r.badges.map((b) => (
        <li key={b.id} className="flex items-start gap-3 p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center border-2 border-navy text-navy">
            <Icon icon={MedalIcon} />
          </span>
          <div className="min-w-0">
            <p className="font-semibold">{b.name}</p>
            <p className="text-sm text-muted-foreground">{b.description}</p>
            <p className="font-mono text-xs text-muted-foreground">
              Earned {new Date(b.awardedAt).toLocaleDateString('en-GB')}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
