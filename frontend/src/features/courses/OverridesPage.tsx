import type {
  OutlineDto,
  UnlockOverrideDto,
  UnlockOverrideList,
  UnlockRuleList,
} from '@lms/backend/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { api } from '../../shared/api/client';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { ConfirmDialog } from '../../shared/ui/dialog';
import { Field } from '../../shared/ui/field';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { courseKeys, getOutline, listParticipants } from './courses.api';

const overridesKey = (id: string) => ['courses', 'overrides', id] as const;
const rulesKey = (id: string) => ['courses', 'unlock-rules', id] as const;

type State = 'in force' | 'expired' | 'revoked';
export const overrideState = (o: UnlockOverrideDto, now = Date.now()): State =>
  o.revokedAt ? 'revoked' : o.expiresAt && Date.parse(o.expiresAt) <= now ? 'expired' : 'in force';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The name of a module or item of this class, as the outline has it. */
function titles(outline: OutlineDto): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of outline.modules) {
    out.set(m.id, `Module: ${m.title}`);
    for (const i of m.items) out.set(i.id, i.title);
  }
  return out;
}

/** Instructors, assistants and administrators open locked content for ONE learner, with a reason (the API checks who). */
export function OverridesPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const list = useQuery({
    queryKey: overridesKey(id),
    queryFn: ({ signal }) =>
      api<UnlockOverrideList>(`/offerings/${id}/unlock-overrides`, { signal }),
  });
  const rules = useQuery({
    queryKey: rulesKey(id),
    queryFn: ({ signal }) => api<UnlockRuleList>(`/offerings/${id}/unlock-rules`, { signal }),
  });
  const outline = useQuery({
    queryKey: courseKeys.outline(id),
    queryFn: ({ signal }) => getOutline(id, signal),
  });
  const failed = [list, rules, outline].find((q) => q.isError);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Unlock for a learner"
        description="Open locked content for one learner. The learner sees that it was opened for them; the reason stays with the staff."
      />
      {failed ? (
        <ErrorState
          error={failed.error}
          onRetry={() => {
            void list.refetch();
            void rules.refetch();
            void outline.refetch();
          }}
        />
      ) : !list.data || !rules.data || !outline.data ? (
        <ListSkeleton rows={5} label="Loading the overrides" />
      ) : (
        <>
          <Grant offeringId={id} rules={rules.data} names={titles(outline.data)} />
          <Granted offeringId={id} items={list.data.items} names={titles(outline.data)} />
        </>
      )}
    </div>
  );
}

function Grant({
  offeringId,
  rules,
  names,
}: {
  offeringId: string;
  rules: UnlockRuleList;
  names: Map<string, string>;
}) {
  const qc = useQueryClient();
  const learners = useInfiniteQuery({
    queryKey: ['courses', 'override-learners', offeringId],
    queryFn: ({ pageParam, signal }) =>
      listParticipants(offeringId, { participation: 'learner' }, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const [learner, setLearner] = useState('');
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [until, setUntil] = useState('');
  // only something a rule holds back can be opened
  const targets = [...new Map(rules.items.map((r) => [r.targetId, r.targetKind])).entries()];
  const grant = useMutation({
    mutationFn: () =>
      api<UnlockOverrideDto>(`/offerings/${offeringId}/unlock-overrides`, {
        method: 'POST',
        body: {
          participantId: learner,
          targetKind: targets.find(([t]) => t === target)?.[1],
          targetId: target,
          reason: reason.trim(),
          ...(until ? { expiresAt: new Date(until).toISOString() } : {}),
        },
      }),
    onSuccess: async (o) => {
      // an override already in force is left as it is: say so instead of claiming the new reason and end were stored
      if (o.reason !== reason.trim())
        toast.error(
          `${o.learnerName} already has an override for this. Revoke it first to change it.`,
        );
      else {
        toast.success(`Opened for ${o.learnerName}.`);
        setReason('');
        setUntil('');
      }
      await qc.invalidateQueries({ queryKey: overridesKey(offeringId) });
    },
    onError: (err) => toast.error(describeError(err)),
  });
  if (targets.length === 0)
    return (
      <EmptyState
        title="Nothing here is locked by a rule"
        description="An override sets aside an unlock rule for one learner. This class has no unlock rule."
      />
    );
  const people = learners.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Card title="Open for a learner">
      {learners.isError ? (
        <ErrorState error={learners.error} onRetry={() => void learners.refetch()} />
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            grant.mutate();
          }}
        >
          <Select
            label="Learner"
            value={learner}
            required
            onChange={(e) => setLearner(e.target.value)}
          >
            <option value="">Choose a learner</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
                {p.email ? ` (${p.email})` : ''}
              </option>
            ))}
          </Select>
          {learners.hasNextPage && (
            <Button
              variant="secondary"
              loading={learners.isFetchingNextPage}
              onClick={() => void learners.fetchNextPage()}
            >
              Load more learners
            </Button>
          )}
          <Select
            label="What to open"
            value={target}
            required
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">Choose a locked module or item</option>
            {targets.map(([t]) => (
              <option key={t} value={t}>
                {names.get(t) ?? 'An item that was removed'}
              </option>
            ))}
          </Select>
          <Field
            label="Reason"
            name="reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            minLength={3}
            maxLength={500}
            hint="Recorded in the audit log. The learner does not see it."
          />
          <Field
            label="Ends (optional)"
            name="until"
            type="datetime-local"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
            hint="Your own time. Empty: until somebody revokes it."
          />
          <Button type="submit" loading={grant.isPending}>
            Open for this learner
          </Button>
        </form>
      )}
    </Card>
  );
}

function Granted({
  offeringId,
  items,
  names,
}: {
  offeringId: string;
  items: UnlockOverrideDto[];
  names: Map<string, string>;
}) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState<UnlockOverrideDto | null>(null);
  const revoke = useMutation({
    mutationFn: (o: UnlockOverrideDto) =>
      api(`/offerings/${offeringId}/unlock-overrides/${o.id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast.success('Override revoked.');
      setAsking(null);
      await qc.invalidateQueries({ queryKey: overridesKey(offeringId) });
    },
    onError: (err) => toast.error(describeError(err)),
  });
  const name = (o: UnlockOverrideDto) => names.get(o.targetId) ?? 'An item that was removed';
  return (
    <Card title="Overrides">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing has been opened for anybody.</p>
      ) : (
        <ul className="divide-y divide-border">
          {[...items].reverse().map((o) => {
            const state = overrideState(o);
            return (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="font-semibold break-words">
                    {o.learnerName} · {name(o)}
                  </p>
                  <p className="break-words">{o.reason}</p>
                  <p className="text-muted-foreground">
                    Given {when(o.grantedAt)}
                    {o.expiresAt ? ` · ends ${when(o.expiresAt)}` : ' · no end'}
                    {o.revokedAt ? ` · revoked ${when(o.revokedAt)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={state === 'in force' ? 'success' : 'neutral'}>{state}</Badge>
                  {state === 'in force' && (
                    <Button
                      variant="secondary"
                      aria-label={`Revoke the override of ${o.learnerName} for ${name(o)}`}
                      onClick={() => setAsking(o)}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        onConfirm={() => asking && revoke.mutate(asking)}
        pending={revoke.isPending}
        title="Revoke this override?"
        description={
          asking ? `${name(asking)} will be locked for ${asking.learnerName} again.` : ''
        }
        confirmLabel="Revoke override"
      />
    </Card>
  );
}
