import type { BadgeDto, RewardSettings } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { field, useWrite } from './parts';
import { badges, createBadge, keys, patchBadge, patchXpRules, xpRules } from './training.api';

export const METRIC_WORDS: Record<BadgeDto['metric'], string> = {
  total_xp: 'XP earned',
  items_completed: 'Lessons completed',
  assessments_passed: 'Assessments passed',
  milestones: 'Milestones reached',
  certificates: 'Certificates earned',
  longest_streak: 'Longest streak, days',
};

const XP_FIELDS: { name: keyof RewardSettings; label: string; max: number }[] = [
  { name: 'itemPoints', label: 'A lesson completed', max: 1000 },
  { name: 'assessmentPoints', label: 'An assessment passed', max: 5000 },
  { name: 'milestonePoints', label: 'A milestone reached', max: 10_000 },
  { name: 'certificatePoints', label: 'A certificate', max: 50_000 },
  { name: 'dailyCap', label: 'Most XP in one day', max: 100_000 },
];

export function RewardsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="XP and badges"
        description="What learners earn and when a badge is given. A change applies to what happens from now on."
      />
      <XpRules />
      <Badges />
    </div>
  );
}

function XpRules() {
  const q = useQuery({ queryKey: keys.xp, queryFn: ({ signal }) => xpRules(signal) });
  const save = useWrite((body: Partial<RewardSettings>) => patchXpRules(body), 'XP rules saved.', [
    keys.xp,
  ]);
  return (
    <Card title="XP rules">
      {q.isPending ? (
        <ListSkeleton rows={3} label="Loading the XP rules" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <form
          key={JSON.stringify(q.data)}
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            save.mutate(
              Object.fromEntries(XP_FIELDS.map((f) => [f.name, Number(field(form, f.name))])),
            );
          }}
        >
          {XP_FIELDS.map((f) => (
            <Field
              key={f.name}
              label={f.label}
              name={f.name}
              type="number"
              min={0}
              max={f.max}
              required
              defaultValue={q.data[f.name]}
            />
          ))}
          <Button type="submit" loading={save.isPending} className="sm:col-start-1">
            Save XP rules
          </Button>
        </form>
      )}
    </Card>
  );
}

function Badges() {
  const q = useQuery({ queryKey: keys.badges, queryFn: ({ signal }) => badges(signal) });
  const stale = [keys.badges];
  const patch = useWrite(
    (v: { id: string; body: Record<string, unknown> }) => patchBadge(v.id, v.body),
    'Badge saved.',
    stale,
  );
  const create = useWrite(
    (body: Record<string, unknown>) => createBadge(body),
    'Badge added.',
    stale,
  );
  return (
    <Card title="Badges">
      {q.isPending ? (
        <ListSkeleton rows={4} label="Loading badges" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <EmptyState title="No badges yet" />
      ) : (
        <ul className="space-y-3">
          {q.data.items.map((b) => (
            <li key={`${b.id}-${b.threshold}-${b.name}`}>
              <form
                className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_10rem_auto_auto] sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  patch.mutate({
                    id: b.id,
                    body: {
                      name: field(form, 'name'),
                      threshold: Number(field(form, 'threshold')),
                    },
                  });
                }}
              >
                <Field
                  label={`Name (${METRIC_WORDS[b.metric]})`}
                  name="name"
                  defaultValue={b.name}
                  required
                  maxLength={80}
                />
                <Field
                  label="Given at"
                  name="threshold"
                  type="number"
                  min={1}
                  required
                  defaultValue={b.threshold}
                />
                <Button type="submit" variant="secondary" aria-label={`Save badge ${b.name}`}>
                  Save
                </Button>
                <Button
                  variant="secondary"
                  aria-label={`${b.archived ? 'Restore' : 'Archive'} badge ${b.name}`}
                  onClick={() => patch.mutate({ id: b.id, body: { archived: !b.archived } })}
                >
                  {b.archived ? 'Restore' : 'Archive'}
                </Button>
                {b.archived && <Badge tone="warning">Archived</Badge>}
              </form>
            </li>
          ))}
        </ul>
      )}
      <h3 className="mt-5 mb-2 font-semibold">New badge</h3>
      <form
        className="grid gap-2 sm:grid-cols-[1fr_14rem_8rem_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = field(form, 'badgeName');
          create.mutate(
            {
              key: name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 40),
              name,
              metric: field(form, 'metric'),
              threshold: Number(field(form, 'at')),
            },
            { onSuccess: () => form.reset() },
          );
        }}
      >
        <Field label="Badge name" name="badgeName" required maxLength={80} />
        <Select label="Counts" name="metric" defaultValue="total_xp">
          {Object.entries(METRIC_WORDS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Field label="Threshold" name="at" type="number" min={1} required />
        <Button type="submit" variant="accent" loading={create.isPending}>
          Add badge
        </Button>
      </form>
    </Card>
  );
}
