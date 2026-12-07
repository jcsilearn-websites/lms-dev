import type { MyRewards } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Icon } from '../../shared/ui/icon';
import { FireIcon, MedalIcon } from '../../shared/ui/icons';
import { Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { learningKeys, myRewards } from './learning.api';
import { day } from './words';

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

/** XP, streak and badges. */
export function AchievementsPage() {
  const q = useQuery({
    queryKey: learningKeys.rewards,
    queryFn: ({ signal }) => myRewards(signal),
  });
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Achievements" description="Your points, streak and badges." />
      {q.isPending ? (
        <ListSkeleton rows={3} label="Loading your achievements" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Card title="XP">
              <p className="text-4xl font-bold tabular-nums">{q.data.totalXp}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {plural(q.data.itemsCompleted, 'item')} completed,{' '}
                {plural(q.data.assessmentsPassed, 'quiz', 'quizzes')} passed
              </p>
            </Card>
            <Card title="Streak">
              <p className="flex items-center gap-2 text-4xl font-bold tabular-nums">
                <Icon icon={FireIcon} size="xl" className="text-primary" />
                {plural(q.data.currentStreak, 'day')}
              </p>
              <p className="mt-1 text-sm">{streakNote(q.data)}</p>
              <p className="text-sm text-muted-foreground">
                Longest: {plural(q.data.longestStreak, 'day')}. Days follow your college's clock.
              </p>
              {q.data.forgivenDays.length > 0 && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Forgiven by the grace rule (one missed day a week):{' '}
                  {q.data.forgivenDays.slice(0, 5).map(day).join(', ')}
                </p>
              )}
            </Card>
          </div>
          <section aria-labelledby="badges">
            <h2 id="badges" className="mb-3 text-lg font-semibold">
              Badges
            </h2>
            {q.data.badges.length === 0 ? (
              <EmptyState
                icon={MedalIcon}
                title="No badge yet"
                description="Badges are given as you complete items and quizzes."
              />
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {q.data.badges.map((b) => (
                  <li key={b.id} className="card flex items-start gap-3 p-4">
                    <Icon icon={MedalIcon} size="tile" />
                    <div className="min-w-0">
                      <p className="font-semibold">{b.name}</p>
                      <p className="text-sm text-muted-foreground">{b.description}</p>
                      <p className="text-xs text-muted-foreground">
                        Earned {new Date(b.awardedAt).toLocaleDateString('en-GB')}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
