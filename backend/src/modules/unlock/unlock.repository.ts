import { sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';
import { type AccessRow, type AccessSpec, accessCte } from '../courses';

// SQL only. The access CTE (may the caller act in this offering) travels in the same statement as the work.
export type Row = Record<string, unknown>;
const asAcc = (v: unknown): AccessRow | null => (v as AccessRow | null) ?? null;
const ok = sql`EXISTS (SELECT 1 FROM acc WHERE acc.visible AND acc.allowed)`;
const ruleJson = sql`jsonb_build_object('id', r.id, 'targetKind', r.target_kind, 'targetId', r.target_id,
  'ruleKind', r.rule_kind, 'refItemId', r.ref_item_id, 'minPercent', r.min_percent, 'unlockAt', r.unlock_at, 'createdAt', r.created_at)`;

/** One override (alias o) as the caller who may grant it sees it: with the learner's name and the reason. */
const overrideJson = sql`jsonb_build_object('id', o.id, 'participantId', o.participant_id, 'targetKind', o.target_kind,
  'targetId', o.target_id, 'reason', o.reason, 'grantedAt', o.granted_at, 'expiresAt', o.expires_at, 'revokedAt', o.revoked_at,
  'learnerName', coalesce((SELECT u.display_name FROM lms.course_participants p
      JOIN lms.member_identity u ON u.tenant_id = p.tenant_id AND u.membership_id = p.membership_id
     WHERE p.tenant_id = o.tenant_id AND p.id = o.participant_id), ''))`;

export interface NewRule {
  id: string;
  targetKind: string;
  targetId: string;
  ruleKind: string;
  refItemId: string | null;
  minPercent: number | null;
  unlockAt: string | null;
  userId: string;
}

export function createUnlockRepository() {
  return {
    async listRules(tx: Executor, a: AccessSpec): Promise<{ acc: AccessRow | null; rows: Row[] }> {
      const r = await tx.execute(sql`
        WITH ${accessCte(a)}
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc,
               coalesce((SELECT jsonb_agg(${ruleJson} ORDER BY r.created_at, r.id) FROM lms.unlock_rules r
                          WHERE r.tenant_id = ${a.tenantId}::uuid AND r.offering_id = ${a.offeringId}::uuid AND ${ok}), '[]'::jsonb) AS rows`);
      return { acc: asAcc(r.rows[0]?.acc), rows: (r.rows[0]?.rows as Row[]) ?? [] };
    },

    /** Takes the offering's advisory lock for this transaction: rule creation (the cycle check) is serialised per offering. */
    async lockOffering(tx: Executor, offeringId: string): Promise<void> {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`unlock:${offeringId}`}, 0))`,
      );
    },

    /** Checks the target and the reference against the offering, then the cycle, then inserts. One statement. */
    async createRule(
      tx: Executor,
      a: AccessSpec,
      n: NewRule,
    ): Promise<{ acc: AccessRow | null; verdict: string; row: Row | null }> {
      const T = sql`${a.tenantId}::uuid`;
      const O = sql`${a.offeringId}::uuid`;
      const res = await tx.execute(sql`
        WITH ${accessCte({ ...a, lock: true })},
        tgt AS (
          SELECT 1 AS x FROM lms.content_modules m
           WHERE ${n.targetKind} = 'module' AND m.tenant_id = ${T} AND m.offering_id = ${O} AND m.id = ${n.targetId}::uuid AND m.deleted_at IS NULL
          UNION ALL
          SELECT 1 FROM lms.content_items i
           WHERE ${n.targetKind} = 'item' AND i.tenant_id = ${T} AND i.offering_id = ${O} AND i.id = ${n.targetId}::uuid AND i.deleted_at IS NULL),
        ref AS (
          SELECT i.id, i.kind, i.module_id FROM lms.content_items i
           WHERE ${n.refItemId}::uuid IS NOT NULL AND i.tenant_id = ${T} AND i.offering_id = ${O}
             AND i.id = ${n.refItemId}::uuid AND i.deleted_at IS NULL),
        chk AS (
          SELECT CASE
            WHEN NOT EXISTS (SELECT 1 FROM tgt) THEN 'target_not_found'
            WHEN ${n.refItemId}::uuid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ref) THEN 'ref_not_found'
            WHEN ${n.ruleKind} = 'min_score' AND NOT EXISTS (SELECT 1 FROM ref WHERE kind = 'assessment') THEN 'ref_not_assessment'
            WHEN ${n.refItemId}::uuid IS NOT NULL AND ${n.targetKind} = 'item' AND ${n.targetId}::uuid = ${n.refItemId}::uuid THEN 'self'
            WHEN ${n.refItemId}::uuid IS NOT NULL AND ${n.targetKind} = 'module'
                 AND EXISTS (SELECT 1 FROM ref WHERE module_id = ${n.targetId}::uuid) THEN 'self'
            WHEN ${n.refItemId}::uuid IS NOT NULL
                 AND lms.unlock_would_cycle(${T}, ${O}, ${n.targetKind}, ${n.targetId}::uuid, ${n.refItemId}::uuid) THEN 'cycle'
            ELSE 'ok' END AS v),
        ins AS (
          INSERT INTO lms.unlock_rules (id, tenant_id, offering_id, target_kind, target_id, rule_kind, ref_item_id, min_percent, unlock_at, created_by)
          SELECT ${n.id}::uuid, ${T}, ${O}, ${n.targetKind}, ${n.targetId}::uuid, ${n.ruleKind}, ${n.refItemId}::uuid,
                 ${n.minPercent}::numeric, ${n.unlockAt}::timestamptz, ${n.userId}::uuid
            FROM chk WHERE chk.v = 'ok' AND ${ok}
          RETURNING *)
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc, (SELECT v FROM chk) AS verdict,
               (SELECT ${ruleJson} FROM ins r) AS row`);
      const r = res.rows[0];
      return {
        acc: asAcc(r?.acc),
        verdict: (r?.verdict as string) ?? 'target_not_found',
        row: (r?.row as Row | null) ?? null,
      };
    },

    async deleteRule(
      tx: Executor,
      a: AccessSpec,
      ruleId: string,
    ): Promise<{ acc: AccessRow | null; found: boolean }> {
      const r = await tx.execute(sql`
        WITH ${accessCte({ ...a, lock: true })},
        del AS (DELETE FROM lms.unlock_rules r
                 WHERE r.tenant_id = ${a.tenantId}::uuid AND r.offering_id = ${a.offeringId}::uuid AND r.id = ${ruleId}::uuid AND ${ok}
                RETURNING 1)
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc, EXISTS (SELECT 1 FROM del) AS found`);
      return { acc: asAcc(r.rows[0]?.acc), found: r.rows[0]?.found === true };
    },

    async listOverrides(
      tx: Executor,
      a: AccessSpec,
    ): Promise<{ acc: AccessRow | null; rows: Row[] }> {
      const r = await tx.execute(sql`
        WITH ${accessCte(a)}
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc,
               coalesce((SELECT jsonb_agg(${overrideJson} ORDER BY o.granted_at, o.id)
                           FROM (SELECT * FROM lms.unlock_overrides x
                                  WHERE x.tenant_id = ${a.tenantId}::uuid AND x.offering_id = ${a.offeringId}::uuid AND ${ok}
                                  -- the live ones first, then the newest history: a bounded answer
                                  ORDER BY (x.revoked_at IS NULL) DESC, x.granted_at DESC, x.id LIMIT 500) o), '[]'::jsonb) AS rows`);
      return { acc: asAcc(r.rows[0]?.acc), rows: (r.rows[0]?.rows as Row[]) ?? [] };
    },

    /** Grants an override: the learner must be an active learner of THIS offering and the target must belong to it. Idempotent. */
    async grantOverride(
      tx: Executor,
      a: AccessSpec,
      n: {
        id: string;
        participantId: string;
        targetKind: string;
        targetId: string;
        reason: string;
        expiresAt: string | null;
        userId: string;
      },
    ): Promise<{ acc: AccessRow | null; verdict: string; row: Row | null; created: boolean }> {
      const T = sql`${a.tenantId}::uuid`;
      const O = sql`${a.offeringId}::uuid`;
      const res = await tx.execute(sql`
        WITH ${accessCte({ ...a, lock: true })},
        part AS (SELECT p.id FROM lms.course_participants p
                  WHERE p.tenant_id = ${T} AND p.offering_id = ${O} AND p.id = ${n.participantId}::uuid
                    AND p.participation = 'learner' AND p.status = 'active'),
        tgt AS (
          SELECT 1 FROM lms.content_modules m WHERE ${n.targetKind} = 'module' AND m.tenant_id = ${T} AND m.offering_id = ${O} AND m.id = ${n.targetId}::uuid
          UNION ALL
          SELECT 1 FROM lms.content_items i WHERE ${n.targetKind} = 'item' AND i.tenant_id = ${T} AND i.offering_id = ${O} AND i.id = ${n.targetId}::uuid),
        chk AS (SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM part) THEN 'participant_not_found'
                            WHEN NOT EXISTS (SELECT 1 FROM tgt) THEN 'target_not_found'
                            WHEN ${n.expiresAt}::timestamptz <= now() THEN 'expired' ELSE 'ok' END AS v),
        ins AS (
          INSERT INTO lms.unlock_overrides AS old
                 (id, tenant_id, offering_id, participant_id, target_kind, target_id, reason, granted_by, expires_at)
          SELECT ${n.id}::uuid, ${T}, ${O}, ${n.participantId}::uuid, ${n.targetKind}, ${n.targetId}::uuid, ${n.reason},
                 ${n.userId}::uuid, ${n.expiresAt}::timestamptz
            FROM chk WHERE chk.v = 'ok' AND ${ok}
          -- a live override is left as it is; one that has EXPIRED is granted again (the audit log keeps both grants)
          ON CONFLICT (tenant_id, participant_id, target_kind, target_id) WHERE revoked_at IS NULL DO UPDATE
             SET reason = EXCLUDED.reason, granted_by = EXCLUDED.granted_by, granted_at = now(), expires_at = EXCLUDED.expires_at
           WHERE old.expires_at <= now()
          RETURNING *),
        cur AS (SELECT * FROM ins
                UNION ALL
                SELECT o.* FROM lms.unlock_overrides o
                 WHERE NOT EXISTS (SELECT 1 FROM ins) AND (SELECT v FROM chk) = 'ok' AND ${ok}
                   AND o.tenant_id = ${T} AND o.participant_id = ${n.participantId}::uuid
                   AND o.target_kind = ${n.targetKind} AND o.target_id = ${n.targetId}::uuid AND o.revoked_at IS NULL)
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc, (SELECT v FROM chk) AS verdict,
               EXISTS (SELECT 1 FROM ins) AS created,
               (SELECT ${overrideJson} FROM cur o LIMIT 1) AS row`);
      const r = res.rows[0];
      return {
        acc: asAcc(r?.acc),
        verdict: (r?.verdict as string) ?? 'participant_not_found',
        row: (r?.row as Row | null) ?? null,
        created: r?.created === true,
      };
    },

    async revokeOverride(
      tx: Executor,
      a: AccessSpec,
      id: string,
    ): Promise<{ acc: AccessRow | null; row: Row | null }> {
      const r = await tx.execute(sql`
        WITH ${accessCte({ ...a, lock: true })},
        upd AS (UPDATE lms.unlock_overrides o SET revoked_at = coalesce(o.revoked_at, now())
                 WHERE o.tenant_id = ${a.tenantId}::uuid AND o.offering_id = ${a.offeringId}::uuid AND o.id = ${id}::uuid AND ${ok}
                RETURNING o.*)
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc,
               (SELECT ${overrideJson} FROM upd o) AS row`);
      return { acc: asAcc(r.rows[0]?.acc), row: (r.rows[0]?.row as Row | null) ?? null };
    },
  };
}
export type UnlockRepository = ReturnType<typeof createUnlockRepository>;
