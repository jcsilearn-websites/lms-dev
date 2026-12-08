import type { OutlineDto, UnlockRuleList } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../shared/ui/button';
import { ConfirmDialog } from '../../shared/ui/dialog';
import { Field } from '../../shared/ui/field';
import { Card, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { courseKeys, getOffering, getOutline } from '../courses/courses.api';
import { field, useWrite } from './parts';
import { addUnlockRule, keys, removeUnlockRule, unlockRules } from './training.api';

type Rule = UnlockRuleList['items'][number];

function names(outline: OutlineDto): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of outline.modules) {
    map.set(m.id, `Module: ${m.title}`);
    for (const i of m.items) map.set(i.id, i.title);
  }
  return map;
}

export function ruleWords(rule: Rule, name: (id: string) => string): string {
  const target = name(rule.targetId);
  if (rule.ruleKind === 'after_complete')
    return `${target} opens after "${name(rule.refItemId ?? '')}" is finished`;
  if (rule.ruleKind === 'min_score')
    return `${target} opens after a score of ${rule.minPercent}% in "${name(rule.refItemId ?? '')}"`;
  return `${target} opens on ${new Date(rule.unlockAt ?? '').toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`;
}

/** The unlock rules of one class. Instructors of the class write them; administrators read. */
export function UnlockPage() {
  const id = useRouterState({ select: (s) => s.location.pathname }).split('/')[3] ?? '';
  const offering = useQuery({
    queryKey: courseKeys.offering(id),
    queryFn: ({ signal }) => getOffering(id, signal),
  });
  const outline = useQuery({
    queryKey: courseKeys.outline(id),
    queryFn: ({ signal }) => getOutline(id, signal),
  });
  const rules = useQuery({
    queryKey: keys.rules(id),
    queryFn: ({ signal }) => unlockRules(id, signal),
  });
  const [leaving, setLeaving] = useState<{ id: string; words: string } | null>(null);
  const remove = useWrite(
    (ruleId: string) => removeUnlockRule(id, ruleId),
    'Rule removed.',
    [keys.rules(id)],
    () => setLeaving(null),
  );
  const failed = [offering, outline, rules].find((q) => q.isError);
  if (failed) return <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />;
  if (!offering.data || !outline.data || !rules.data)
    return <ListSkeleton rows={4} label="Loading the rules" />;
  const lookup = names(outline.data);
  const name = (x: string) => lookup.get(x) ?? 'an item that was removed';
  const canEdit = offering.data.myParticipation === 'instructor';
  return (
    <div className="space-y-4">
      <PageHeader
        title={`Unlock rules: ${offering.data.courseTitle}`}
        description={
          canEdit
            ? 'A learner sees a locked item with the rule in words. Staff are never blocked.'
            : 'Only an instructor of this class changes the rules; you can read them.'
        }
      />
      <ul className="space-y-2">
        {rules.data.items.map((r) => {
          const words = ruleWords(r, name);
          return (
            <li key={r.id} className="card flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="min-w-0 break-words text-sm">{words}</span>
              {canEdit && (
                <Button
                  variant="secondary"
                  onClick={() => setLeaving({ id: r.id, words })}
                  aria-label={`Remove the rule: ${words}`}
                >
                  Remove
                </Button>
              )}
            </li>
          );
        })}
        {rules.data.items.length === 0 && (
          <li className="text-sm text-muted-foreground">No rule: everything published is open.</li>
        )}
      </ul>
      {canEdit && <NewRule offeringId={id} outline={outline.data} />}
      <ConfirmDialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        onConfirm={() => leaving && remove.mutate(leaving.id)}
        pending={remove.isPending}
        title="Remove this rule?"
        description={leaving?.words ?? ''}
        confirmLabel="Remove rule"
      />
    </div>
  );
}

function NewRule({ offeringId, outline }: { offeringId: string; outline: OutlineDto }) {
  const [kind, setKind] = useState<'after_complete' | 'min_score' | 'date'>('after_complete');
  const items = outline.modules.flatMap((m) => m.items);
  const add = useWrite(
    (body: Record<string, unknown>) => addUnlockRule(offeringId, body),
    'Rule added.',
    [keys.rules(offeringId)],
  );
  const refs = kind === 'min_score' ? items.filter((i) => i.kind === 'assessment') : items;
  return (
    <Card title="New rule">
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const [targetKind, targetId] = field(form, 'target').split(':');
          add.mutate({
            targetKind,
            targetId,
            ruleKind: kind,
            ...(kind === 'date'
              ? { unlockAt: new Date(field(form, 'at')).toISOString() }
              : { refItemId: field(form, 'ref') }),
            ...(kind === 'min_score' ? { minPercent: Number(field(form, 'percent')) } : {}),
          });
        }}
      >
        <Select label="What opens" name="target" required defaultValue="">
          <option value="" disabled>
            Choose
          </option>
          {outline.modules.map((m) => (
            <optgroup key={m.id} label={m.title}>
              <option value={`module:${m.id}`}>The whole module: {m.title}</option>
              {m.items.map((i) => (
                <option key={i.id} value={`item:${i.id}`}>
                  {i.title}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <Select label="When" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="after_complete">After something is finished</option>
          <option value="min_score">After a minimum score</option>
          <option value="date">On a date</option>
        </Select>
        {kind === 'date' ? (
          <Field label="Opens at" name="at" type="datetime-local" required />
        ) : (
          <Select label="Which item" name="ref" required defaultValue="" key={kind}>
            <option value="" disabled>
              Choose
            </option>
            {refs.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title}
              </option>
            ))}
          </Select>
        )}
        {kind === 'min_score' && (
          <Field
            label="Minimum score (%)"
            name="percent"
            type="number"
            min={0}
            max={100}
            step="0.01"
            required
          />
        )}
        <Button type="submit" loading={add.isPending} className="sm:col-start-1">
          Add rule
        </Button>
      </form>
    </Card>
  );
}
