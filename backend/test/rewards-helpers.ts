import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { newId } from '../src/core/uuid';
import type { TestApp } from './app';
import type { Exam } from './assessments-helpers';
import { doc, type Json, ok } from './courses-helpers';

// Shared setup of the step 15 C tests (XP, streaks, badges, boards, recommendations, program numbers).

export async function textItem(e: Exam, title: string): Promise<Json> {
  return ok(
    await e.instructor.client.post(`/offerings/${e.offeringId}/modules/${e.moduleId}/items`, {
      kind: 'text',
      title,
      body: doc(title),
      published: true,
    }),
  );
}

export const complete = (e: Exam, learner: number, itemId: string) =>
  // biome-ignore lint/style/noNonNullAssertion: the exam fixture holds the learner
  e.learners[learner]!.client.post(`/offerings/${e.offeringId}/items/${itemId}/progress/complete`);

/** A waiting completion written as the triggers write it, with an instant of the test's choice. */
export async function event(
  owner: pg.Pool,
  o: {
    tenantId: string;
    membershipId: string;
    at: string;
    offeringId?: string;
    programId?: string;
    sourceType?: 'item' | 'assessment' | 'milestone' | 'certificate';
    sourceId?: string;
  },
): Promise<string> {
  const sourceId = o.sourceId ?? randomUUID();
  await owner.query(
    `INSERT INTO lms.xp_events (tenant_id, membership_id, source_type, source_id, offering_id, program_id, occurred_at, not_before)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7) ON CONFLICT DO NOTHING`,
    [
      o.tenantId,
      o.membershipId,
      o.sourceType ?? 'item',
      sourceId,
      o.offeringId ?? null,
      o.programId ?? null,
      o.at,
    ],
  );
  return sourceId;
}

export const ledger = async (owner: pg.Pool, membershipId: string): Promise<Json[]> =>
  (
    await owner.query(
      `SELECT source_type, source_id, points, local_day::text AS day FROM lms.xp_ledger
        WHERE membership_id = $1 ORDER BY occurred_at, source_type, source_id`,
      [membershipId],
    )
  ).rows;

export const totals = async (owner: pg.Pool, membershipId: string): Promise<Json | undefined> =>
  (
    await owner.query(
      `SELECT total_xp, items_completed, assessments_passed, milestones, certificates, streak_run, longest_streak,
              last_active_day::text AS last_active_day, last_bridge_day::text AS last_bridge_day
         FROM lms.learner_rewards WHERE membership_id = $1`,
      [membershipId],
    )
  ).rows[0];

export const award = (t: TestApp, now?: Date) =>
  t.app.modules.rewards.service.award(now ? { now } : {});
export const refreshBoards = (t: TestApp, now?: Date) =>
  t.app.modules.rewards.service.refreshBoards(now ? { now } : {});

export const runJob = async (t: TestApp, name: string) => {
  const h = t.app.modules.handlers[name];
  if (!h) throw new Error(`no handler ${name}`);
  return h.run(
    {},
    {
      jobId: newId(),
      queue: name,
      tenantId: null,
      attempt: 1,
      maxAttempts: 3,
      signal: new AbortController().signal,
    },
  );
};
