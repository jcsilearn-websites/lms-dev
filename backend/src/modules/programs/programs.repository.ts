import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';

// SQL only. Every function takes the transaction the service opened (row-level security limits it to the college).
export type Row = Record<string, unknown>;
const j = (v: unknown): SQL => sql`${JSON.stringify(v)}::jsonb`;
const arr = (ids: string[]): SQL => sql`${`{${ids.join(',')}}`}::uuid[]`;

const detailJson = sql`jsonb_build_object(
  'id', p.id, 'code', p.code, 'title', p.title, 'description', p.description, 'status', p.status,
  'durationWeeks', p.duration_weeks, 'completionRules', p.completion_rules, 'levelThresholds', p.level_thresholds,
  'finalItemId', p.final_item_id, 'requirePlatformApproval', p.require_platform_approval,
  'showScoresInVerification', p.show_scores_in_verification, 'origin', p.origin,
  'packageCode', p.package_code, 'packageVersion', p.package_version,
  'stages', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', s.id, 'position', s.position, 'title', s.title, 'milestoneItemId', s.milestone_item_id,
      'offerings', coalesce((SELECT jsonb_agg(jsonb_build_object('offeringId', so.offering_id, 'courseCode', c.code,
                                    'title', coalesce(o.title_override, c.title)) ORDER BY c.code, so.offering_id)
                               FROM lms.stage_offerings so
                               JOIN lms.course_offerings o ON o.tenant_id = so.tenant_id AND o.id = so.offering_id
                               JOIN lms.courses c ON c.tenant_id = o.tenant_id AND c.id = o.course_id
                              WHERE so.tenant_id = s.tenant_id AND so.stage_id = s.id), '[]'::jsonb)
    ) ORDER BY s.position) FROM lms.training_stages s WHERE s.tenant_id = p.tenant_id AND s.program_id = p.id), '[]'::jsonb),
  'skills', coalesce((SELECT jsonb_agg(jsonb_build_object('skillId', ps.skill_id, 'key', k.key, 'name', k.name,
                                  'levels', ps.levels, 'minPercent', ps.min_percent) ORDER BY k.key)
                        FROM lms.program_skills ps
                        JOIN lms.skills k ON k.tenant_id = ps.tenant_id AND k.id = ps.skill_id
                       WHERE ps.tenant_id = p.tenant_id AND ps.program_id = p.id), '[]'::jsonb),
  'createdAt', p.created_at, 'updatedAt', p.updated_at)`;

const batchJson = (b: SQL): SQL => sql`jsonb_build_object(
  'id', ${b}.id, 'programId', ${b}.program_id, 'name', ${b}.name, 'startDate', ${b}.start_date, 'status', ${b}.status,
  'learnerCount', (SELECT count(*) FROM lms.batch_learners bl
                    WHERE bl.tenant_id = ${b}.tenant_id AND bl.batch_id = ${b}.id AND bl.status = 'active')::integer,
  'trainerCount', (SELECT count(*) FROM lms.batch_trainers bt
                    WHERE bt.tenant_id = ${b}.tenant_id AND bt.batch_id = ${b}.id AND bt.status = 'active')::integer,
  'createdAt', ${b}.created_at)`;

/** the caller's ACTIVE enrolments, one per program, in an active membership */
const myEnrolments = (t: string, userId: string): SQL => sql`
  SELECT DISTINCT ON (p.id) tm.id AS membership_id, p.id AS program_id, p.code, p.title, p.description, p.duration_weeks,
         b.name AS batch_name, b.start_date, bl.enrolled_at
    FROM lms.tenant_memberships tm
    JOIN lms.batch_learners bl ON bl.tenant_id = tm.tenant_id AND bl.membership_id = tm.id AND bl.status = 'active'
    JOIN lms.training_programs p ON p.tenant_id = bl.tenant_id AND p.id = bl.program_id AND p.status <> 'archived'
    JOIN lms.training_batches b ON b.tenant_id = bl.tenant_id AND b.id = bl.batch_id
   WHERE tm.tenant_id = ${t}::uuid AND tm.user_id = ${userId}::uuid AND tm.status = 'active'
   ORDER BY p.id, bl.enrolled_at DESC`;

/** the items the learner `e` can see in the program's published courses, one row per item */
const myItems = (t: string): SQL => sql`
  SELECT st.position AS stage_position, st.id AS stage_id, so.offering_id, cp.id AS participant_id,
         m.position AS module_position, m.id AS module_id, i.id AS item_id, i.position AS item_position, i.title, i.kind,
         i.required, greatest(i.available_from, m.available_from) AS available_from
    FROM lms.training_stages st
    JOIN lms.stage_offerings so ON so.tenant_id = st.tenant_id AND so.stage_id = st.id
    JOIN lms.course_offerings o ON o.tenant_id = so.tenant_id AND o.id = so.offering_id AND o.status = 'published'
    JOIN lms.course_participants cp ON cp.tenant_id = o.tenant_id AND cp.offering_id = o.id
         AND cp.membership_id = e.membership_id AND cp.participation = 'learner' AND cp.status = 'active'
    JOIN lms.content_modules m ON m.tenant_id = o.tenant_id AND m.offering_id = o.id AND m.published AND m.deleted_at IS NULL
    JOIN lms.content_items i ON i.tenant_id = m.tenant_id AND i.module_id = m.id AND i.published AND i.deleted_at IS NULL
   WHERE st.tenant_id = ${t}::uuid AND st.program_id = e.program_id`;

const progressOf = (t: string): SQL => sql`
  LEFT JOIN lms.item_progress ip ON ip.tenant_id = ${t}::uuid AND ip.participant_id = x.participant_id AND ip.item_id = x.item_id`;

export function createProgramsRepository() {
  return {
    async myPrograms(tx: Executor, t: string, userId: string): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT e.program_id AS "programId", e.code, e.title, e.duration_weeks AS "durationWeeks", e.batch_name AS "batchName",
               e.start_date::text AS "startDate", c.done, c.total
          FROM (${myEnrolments(t, userId)} LIMIT 50) e
          CROSS JOIN LATERAL (
            SELECT count(DISTINCT x.item_id) FILTER (WHERE ip.status = 'completed')::integer AS done,
                   count(DISTINCT x.item_id)::integer AS total
              FROM (${myItems(t)}) x ${progressOf(t)}
             WHERE x.required) c
         ORDER BY e.enrolled_at DESC, e.program_id`);
      return r.rows as Row[];
    },

    /** one statement: the enrolment, the stages, their courses, every visible item with its progress and lock, the placement test */
    async myProgram(
      tx: Executor,
      t: string,
      userId: string,
      programId: string,
      now: Date,
    ): Promise<Row | null> {
      const at = sql`${now.toISOString()}::timestamptz`;
      const r = await tx.execute(sql`
        WITH e AS MATERIALIZED (SELECT * FROM (${myEnrolments(t, userId)}) a WHERE a.program_id = ${programId}::uuid),
        items AS MATERIALIZED (
          SELECT x.*, coalesce(ip.status, 'not_started') AS status,
                 CASE WHEN x.available_from > ${at}
                      THEN jsonb_build_object('kind', 'release', 'refTitle', NULL, 'minPercent', NULL, 'at', x.available_from)
                      ELSE (SELECT jsonb_build_object('kind', u.rule_kind, 'refTitle', ref.title, 'minPercent', u.min_percent::float8,
                                                      'at', u.unlock_at)
                              FROM (SELECT lms.unlock_blocked(${t}::uuid, x.participant_id, x.item_id, x.module_id, ${at}) AS v) b
                              JOIN lms.unlock_rules u ON u.tenant_id = ${t}::uuid AND u.id = split_part(b.v, ':', 2)::uuid
                              LEFT JOIN lms.content_items ref ON ref.tenant_id = u.tenant_id AND ref.id = u.ref_item_id)
                 END AS lock
            FROM e CROSS JOIN LATERAL (${myItems(t)}) x ${progressOf(t)})
        SELECT jsonb_build_object(
          'programId', e.program_id, 'code', e.code, 'title', e.title, 'description', e.description,
          'durationWeeks', e.duration_weeks, 'batchName', e.batch_name, 'startDate', e.start_date,
          'done', (SELECT count(DISTINCT item_id) FROM items WHERE required AND status = 'completed'),
          'total', (SELECT count(DISTINCT item_id) FROM items WHERE required),
          'placement', (SELECT jsonb_build_object('offeringId', x.offering_id, 'itemId', x.item_id, 'title', x.title,
                                 'taken', EXISTS (SELECT 1 FROM lms.attempts a WHERE a.tenant_id = ${t}::uuid
                                                     AND a.participant_id = x.participant_id AND a.assessment_item_id = x.item_id
                                                     AND a.status <> 'in_progress'))
                          FROM lms.placement_tests pt
                          JOIN items x ON x.item_id = pt.item_id
                         WHERE pt.tenant_id = ${t}::uuid AND pt.program_id = e.program_id
                         LIMIT 1),
          'stages', coalesce((
            SELECT jsonb_agg(jsonb_build_object('stageId', s.id, 'title', s.title, 'courses', coalesce((
                     SELECT jsonb_agg(jsonb_build_object('offeringId', so.offering_id,
                              'title', coalesce(o.title_override, c.title),
                              'items', coalesce((SELECT jsonb_agg(jsonb_build_object('itemId', x.item_id, 'title', x.title,
                                                          'kind', x.kind, 'required', x.required, 'status', x.status, 'lock', x.lock)
                                                          ORDER BY x.module_position, x.module_id, x.item_position, x.item_id)
                                                   FROM items x WHERE x.stage_id = s.id AND x.offering_id = so.offering_id), '[]'::jsonb))
                              ORDER BY c.code, so.offering_id)
                       FROM lms.stage_offerings so
                       JOIN lms.course_offerings o ON o.tenant_id = so.tenant_id AND o.id = so.offering_id AND o.status = 'published'
                       JOIN lms.courses c ON c.tenant_id = o.tenant_id AND c.id = o.course_id
                      WHERE so.tenant_id = ${t}::uuid AND so.stage_id = s.id), '[]'::jsonb))
                   ORDER BY s.position)
              FROM lms.training_stages s WHERE s.tenant_id = ${t}::uuid AND s.program_id = e.program_id), '[]'::jsonb)) AS doc
          FROM e`);
      return ((r.rows[0] as Row | undefined)?.doc as Row | undefined) ?? null;
    },

    // ------------------------------------------------------------ programs
    /** Inserts; a repeated request key inserts nothing (the caller then reads the stored row). */
    async insertProgram(
      tx: Executor,
      t: string,
      n: {
        id: string;
        code: string;
        title: string;
        description: string;
        durationWeeks: number;
        requestKey: string;
        userId: string;
      },
    ): Promise<boolean> {
      const r = await tx.execute(sql`
        INSERT INTO lms.training_programs (id, tenant_id, code, title, description, duration_weeks, request_key, created_by)
        VALUES (${n.id}::uuid, ${t}::uuid, ${n.code}, ${n.title}, ${n.description}, ${n.durationWeeks}, ${n.requestKey}::uuid, ${n.userId}::uuid)
        ON CONFLICT (tenant_id, request_key) DO NOTHING RETURNING id`);
      return r.rows.length > 0;
    },
    async programByRequestKey(
      tx: Executor,
      t: string,
      key: string,
    ): Promise<{ id: string; createdBy: string } | null> {
      const r = await tx.execute(sql`SELECT id, created_by AS "createdBy" FROM lms.training_programs
        WHERE tenant_id = ${t}::uuid AND request_key = ${key}::uuid`);
      return (r.rows[0] as { id: string; createdBy: string } | undefined) ?? null;
    },
    async lockProgram(
      tx: Executor,
      t: string,
      id: string,
    ): Promise<{ id: string; status: string } | null> {
      const r = await tx.execute(sql`SELECT id, status FROM lms.training_programs
        WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid AND deleted_at IS NULL FOR NO KEY UPDATE`);
      return (r.rows[0] as { id: string; status: string } | undefined) ?? null;
    },
    async getProgram(tx: Executor, t: string, id: string): Promise<Row | null> {
      const r = await tx.execute(sql`SELECT ${detailJson} AS j FROM lms.training_programs p
        WHERE p.tenant_id = ${t}::uuid AND p.id = ${id}::uuid AND p.deleted_at IS NULL`);
      return (r.rows[0]?.j as Row | undefined) ?? null;
    },
    async listPrograms(
      tx: Executor,
      t: string,
      f: { status: string | null; limit: number; after: string | null },
    ): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT jsonb_build_object('id', p.id, 'code', p.code, 'title', p.title, 'status', p.status,
                 'durationWeeks', p.duration_weeks, 'origin', p.origin, 'createdAt', p.created_at,
                 'stageCount', (SELECT count(*) FROM lms.training_stages s WHERE s.tenant_id = p.tenant_id AND s.program_id = p.id)::integer,
                 'batchCount', (SELECT count(*) FROM lms.training_batches b WHERE b.tenant_id = p.tenant_id AND b.program_id = p.id)::integer) AS j,
               p.id
          FROM lms.training_programs p
         WHERE p.tenant_id = ${t}::uuid AND p.deleted_at IS NULL AND (${f.status}::text IS NULL OR p.status = ${f.status})
           AND (${f.after}::uuid IS NULL OR p.id < ${f.after}::uuid)
         ORDER BY p.id DESC LIMIT ${f.limit + 1}`);
      return r.rows.map((x) => ({ ...(x.j as Row), id: x.id }));
    },
    async updateProgram(
      tx: Executor,
      t: string,
      id: string,
      patch: Record<string, unknown>,
    ): Promise<void> {
      const set: SQL[] = [sql`updated_at = now()`];
      const col: Record<string, string> = {
        title: 'title',
        description: 'description',
        durationWeeks: 'duration_weeks',
        status: 'status',
        finalItemId: 'final_item_id',
        requirePlatformApproval: 'require_platform_approval',
        showScoresInVerification: 'show_scores_in_verification',
      };
      for (const [k, c] of Object.entries(col)) {
        if (patch[k] !== undefined) set.push(sql`${sql.identifier(c)} = ${patch[k]}`);
      }
      if (patch.completionRules !== undefined)
        set.push(sql`completion_rules = ${j(patch.completionRules)}`);
      if (patch.levelThresholds !== undefined)
        set.push(sql`level_thresholds = ${j(patch.levelThresholds)}`);
      await tx.execute(sql`UPDATE lms.training_programs SET ${sql.join(set, sql`, `)}
        WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid`);
    },
    /** How many of these items are of this kind AND in an offering of the program. */
    async countItemsInProgram(
      tx: Executor,
      t: string,
      programId: string,
      ids: string[],
      kind: string,
    ): Promise<number> {
      if (ids.length === 0) return 0;
      const r = await tx.execute(sql`SELECT count(*)::integer AS n FROM lms.content_items i
        WHERE i.tenant_id = ${t}::uuid AND i.id = ANY (${arr(ids)}) AND i.kind = ${kind} AND i.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM lms.stage_offerings so WHERE so.tenant_id = i.tenant_id
                        AND so.program_id = ${programId}::uuid AND so.offering_id = i.offering_id)`);
      return Number(r.rows[0]?.n ?? 0);
    },
    async countItemsInStage(tx: Executor, t: string, stageId: string, id: string): Promise<number> {
      const r = await tx.execute(sql`SELECT count(*)::integer AS n FROM lms.content_items i
        WHERE i.tenant_id = ${t}::uuid AND i.id = ${id}::uuid AND i.kind = 'assessment' AND i.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM lms.stage_offerings so WHERE so.tenant_id = i.tenant_id
                        AND so.stage_id = ${stageId}::uuid AND so.offering_id = i.offering_id)`);
      return Number(r.rows[0]?.n ?? 0);
    },
    async countSkills(tx: Executor, t: string, ids: string[]): Promise<number> {
      if (ids.length === 0) return 0;
      const r = await tx.execute(sql`SELECT count(*)::integer AS n FROM lms.skills
        WHERE tenant_id = ${t}::uuid AND id = ANY (${arr(ids)}) AND archived_at IS NULL`);
      return Number(r.rows[0]?.n ?? 0);
    },
    async countOfferings(tx: Executor, t: string, ids: string[]): Promise<number> {
      if (ids.length === 0) return 0;
      const r = await tx.execute(sql`SELECT count(*)::integer AS n FROM lms.course_offerings
        WHERE tenant_id = ${t}::uuid AND id = ANY (${arr(ids)}) AND status <> 'archived'`);
      return Number(r.rows[0]?.n ?? 0);
    },
    async replaceProgramSkills(
      tx: Executor,
      t: string,
      programId: string,
      skills: { skillId: string; levels: unknown; minPercent: number | null }[],
    ): Promise<void> {
      await tx.execute(
        sql`DELETE FROM lms.program_skills WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid`,
      );
      if (skills.length === 0) return;
      await tx.execute(sql`INSERT INTO lms.program_skills (tenant_id, program_id, skill_id, levels, min_percent)
        SELECT ${t}::uuid, ${programId}::uuid, x."skillId", x.levels, x."minPercent"
          FROM jsonb_to_recordset(${j(skills)}) AS x("skillId" uuid, levels jsonb, "minPercent" numeric)`);
    },

    // ------------------------------------------------------------ stages
    async insertStage(
      tx: Executor,
      t: string,
      n: { id: string; programId: string; title: string; milestoneItemId: string | null },
    ): Promise<void> {
      await tx.execute(sql`INSERT INTO lms.training_stages (id, tenant_id, program_id, position, title, milestone_item_id)
        SELECT ${n.id}::uuid, ${t}::uuid, ${n.programId}::uuid,
               coalesce((SELECT max(position) FROM lms.training_stages
                          WHERE tenant_id = ${t}::uuid AND program_id = ${n.programId}::uuid), 0) + 1,
               ${n.title}, ${n.milestoneItemId}::uuid`);
    },
    async stageExists(
      tx: Executor,
      t: string,
      programId: string,
      stageId: string,
    ): Promise<boolean> {
      const r = await tx.execute(sql`SELECT 1 FROM lms.training_stages
        WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid AND id = ${stageId}::uuid`);
      return r.rows.length > 0;
    },
    async updateStage(
      tx: Executor,
      t: string,
      stageId: string,
      patch: { title?: string; milestoneItemId?: string | null },
    ): Promise<void> {
      const set: SQL[] = [];
      if (patch.title !== undefined) set.push(sql`title = ${patch.title}`);
      if (patch.milestoneItemId !== undefined)
        set.push(sql`milestone_item_id = ${patch.milestoneItemId}::uuid`);
      if (set.length === 0) return;
      await tx.execute(sql`UPDATE lms.training_stages SET ${sql.join(set, sql`, `)}
        WHERE tenant_id = ${t}::uuid AND id = ${stageId}::uuid`);
    },
    async stageIds(tx: Executor, t: string, programId: string): Promise<string[]> {
      const r = await tx.execute(sql`SELECT id FROM lms.training_stages
        WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid ORDER BY position`);
      return r.rows.map((x) => x.id as string);
    },
    async reorderStages(tx: Executor, t: string, programId: string, ids: string[]): Promise<void> {
      await tx.execute(sql`UPDATE lms.training_stages s SET position = x.pos
        FROM unnest(${arr(ids)}) WITH ORDINALITY AS x(id, pos)
        WHERE s.tenant_id = ${t}::uuid AND s.program_id = ${programId}::uuid AND s.id = x.id`);
    },
    async deleteStage(tx: Executor, t: string, programId: string, stageId: string): Promise<void> {
      await tx.execute(
        sql`DELETE FROM lms.stage_offerings WHERE tenant_id = ${t}::uuid AND stage_id = ${stageId}::uuid`,
      );
      await tx.execute(sql`DELETE FROM lms.training_stages
        WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid AND id = ${stageId}::uuid`);
      // keep positions 1..n without gaps
      await tx.execute(sql`UPDATE lms.training_stages s SET position = x.pos
        FROM (SELECT id, row_number() OVER (ORDER BY position)::smallint AS pos FROM lms.training_stages
               WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid) x
        WHERE s.tenant_id = ${t}::uuid AND s.id = x.id`);
    },
    /** Replaces the offerings of a stage; returns the number of offerings that belong to ANOTHER stage of the program. */
    async replaceStageOfferings(
      tx: Executor,
      t: string,
      programId: string,
      stageId: string,
      ids: string[],
    ): Promise<number> {
      const taken = await tx.execute(sql`SELECT count(*)::integer AS n FROM lms.stage_offerings
        WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid AND stage_id <> ${stageId}::uuid
          AND offering_id = ANY (${arr(ids)})`);
      if (Number(taken.rows[0]?.n ?? 0) > 0) return Number(taken.rows[0]?.n);
      await tx.execute(sql`DELETE FROM lms.stage_offerings
        WHERE tenant_id = ${t}::uuid AND stage_id = ${stageId}::uuid AND NOT (offering_id = ANY (${arr(ids)}))`);
      await tx.execute(sql`INSERT INTO lms.stage_offerings (tenant_id, program_id, stage_id, offering_id)
        SELECT ${t}::uuid, ${programId}::uuid, ${stageId}::uuid, x FROM unnest(${arr(ids)}) AS x
        ON CONFLICT DO NOTHING`);
      return 0;
    },
    async applyProgram(
      tx: Executor,
      t: string,
      programId: string,
      memberships: string[] | null,
    ): Promise<number> {
      const r = await tx.execute(sql`SELECT lms.program_apply(${t}::uuid, ${programId}::uuid,
        ${memberships === null ? sql`NULL::uuid[]` : arr(memberships)}) AS n`);
      return Number(r.rows[0]?.n ?? 0);
    },
    async batchCount(tx: Executor, t: string, programId: string): Promise<number> {
      const r = await tx.execute(sql`SELECT count(*)::integer AS n FROM lms.training_batches
        WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid`);
      return Number(r.rows[0]?.n ?? 0);
    },

    /** Closes every batch of the program: the row locks make a running enrolment finish first and a later one find it closed. */
    async closeBatches(tx: Executor, t: string, programId: string): Promise<void> {
      await tx.execute(sql`UPDATE lms.training_batches SET status = 'closed', updated_at = now()
        WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid`);
    },
    async activeLearnerCount(tx: Executor, t: string, programId: string): Promise<number> {
      const r = await tx.execute(sql`SELECT count(*)::integer AS n FROM lms.batch_learners
        WHERE tenant_id = ${t}::uuid AND program_id = ${programId}::uuid AND status = 'active'`);
      return Number(r.rows[0]?.n ?? 0);
    },
    async softDeleteProgram(tx: Executor, t: string, programId: string): Promise<void> {
      await tx.execute(sql`UPDATE lms.training_programs SET deleted_at = now(), status = 'archived', updated_at = now()
        WHERE tenant_id = ${t}::uuid AND id = ${programId}::uuid`);
    },

    // ------------------------------------------------------------ batches
    async insertBatch(
      tx: Executor,
      t: string,
      n: {
        id: string;
        programId: string;
        name: string;
        startDate: string;
        requestKey: string;
        userId: string;
      },
    ): Promise<boolean> {
      const r =
        await tx.execute(sql`INSERT INTO lms.training_batches (id, tenant_id, program_id, name, start_date, request_key, created_by)
        VALUES (${n.id}::uuid, ${t}::uuid, ${n.programId}::uuid, ${n.name}, ${n.startDate}::date, ${n.requestKey}::uuid, ${n.userId}::uuid)
        ON CONFLICT (tenant_id, request_key) DO NOTHING RETURNING id`);
      return r.rows.length > 0;
    },
    async batchByRequestKey(
      tx: Executor,
      t: string,
      key: string,
    ): Promise<{ id: string; createdBy: string; programId: string } | null> {
      const r = await tx.execute(sql`SELECT id, created_by AS "createdBy", program_id AS "programId"
        FROM lms.training_batches WHERE tenant_id = ${t}::uuid AND request_key = ${key}::uuid`);
      return (
        (r.rows[0] as { id: string; createdBy: string; programId: string } | undefined) ?? null
      );
    },
    async getBatch(tx: Executor, t: string, id: string): Promise<Row | null> {
      const r = await tx.execute(sql`SELECT ${batchJson(sql`b`)} AS j FROM lms.training_batches b
        WHERE b.tenant_id = ${t}::uuid AND b.id = ${id}::uuid
          AND EXISTS (SELECT 1 FROM lms.training_programs p
                       WHERE p.tenant_id = b.tenant_id AND p.id = b.program_id AND p.deleted_at IS NULL)`);
      return (r.rows[0]?.j as Row | undefined) ?? null;
    },
    /** Locks the batch row (enrolment of one batch is serialised) and says which program it runs. */
    async lockBatch(
      tx: Executor,
      t: string,
      id: string,
    ): Promise<{ id: string; programId: string; status: string } | null> {
      const r =
        await tx.execute(sql`SELECT id, program_id AS "programId", status FROM lms.training_batches
        WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid FOR NO KEY UPDATE`);
      return (r.rows[0] as { id: string; programId: string; status: string } | undefined) ?? null;
    },
    async listBatches(
      tx: Executor,
      t: string,
      programId: string,
      limit: number,
      after: string | null,
    ): Promise<Row[]> {
      const r =
        await tx.execute(sql`SELECT ${batchJson(sql`b`)} AS j, b.id FROM lms.training_batches b
        WHERE b.tenant_id = ${t}::uuid AND b.program_id = ${programId}::uuid AND (${after}::uuid IS NULL OR b.id < ${after}::uuid)
        ORDER BY b.id DESC LIMIT ${limit + 1}`);
      return r.rows.map((x) => ({ ...(x.j as Row), id: x.id }));
    },
    async updateBatch(
      tx: Executor,
      t: string,
      id: string,
      patch: { name?: string; startDate?: string; status?: string },
    ): Promise<boolean> {
      const set: SQL[] = [sql`updated_at = now()`];
      if (patch.name !== undefined) set.push(sql`name = ${patch.name}`);
      if (patch.startDate !== undefined) set.push(sql`start_date = ${patch.startDate}::date`);
      if (patch.status !== undefined) set.push(sql`status = ${patch.status}`);
      // the program is asked about HERE, in a statement that starts after the batch lock was granted: a deletion that held it
      // has committed by now, and a deleted program's batch is never opened again
      const r = await tx.execute(sql`UPDATE lms.training_batches b SET ${sql.join(set, sql`, `)}
        WHERE b.tenant_id = ${t}::uuid AND b.id = ${id}::uuid
          AND EXISTS (SELECT 1 FROM lms.training_programs p
                       WHERE p.tenant_id = b.tenant_id AND p.id = b.program_id AND p.deleted_at IS NULL)
        RETURNING b.id`);
      return r.rows.length > 0;
    },
    /** Which of the requested memberships exist, and with which status. */
    async memberStatuses(tx: Executor, t: string, ids: string[]): Promise<Map<string, string>> {
      const r = await tx.execute(sql`SELECT id, status::text AS status FROM lms.tenant_memberships
        WHERE tenant_id = ${t}::uuid AND id = ANY (${arr(ids)})`);
      return new Map(r.rows.map((x) => [x.id as string, x.status as string]));
    },
    /** Adds (or brings back) learners; returns how many rows are new and how many came back. */
    async addBatchLearners(
      tx: Executor,
      t: string,
      batchId: string,
      programId: string,
      ids: string[],
    ): Promise<{ added: number; restored: number }> {
      if (ids.length === 0) return { added: 0, restored: 0 };
      const r = await tx.execute(sql`
        WITH prev AS (SELECT membership_id, status FROM lms.batch_learners
                       WHERE tenant_id = ${t}::uuid AND batch_id = ${batchId}::uuid AND membership_id = ANY (${arr(ids)})),
        up AS (INSERT INTO lms.batch_learners (tenant_id, batch_id, program_id, membership_id)
               SELECT ${t}::uuid, ${batchId}::uuid, ${programId}::uuid, x FROM unnest(${arr(ids)}) AS x
               ON CONFLICT (tenant_id, batch_id, membership_id)
               DO UPDATE SET status = 'active', removed_at = NULL, enrolled_at = now()
                 WHERE lms.batch_learners.status = 'removed'
               RETURNING membership_id)
        SELECT (SELECT count(*) FROM up WHERE membership_id NOT IN (SELECT membership_id FROM prev))::integer AS added,
               (SELECT count(*) FROM up WHERE membership_id IN (SELECT membership_id FROM prev))::integer AS restored`);
      return { added: Number(r.rows[0]?.added ?? 0), restored: Number(r.rows[0]?.restored ?? 0) };
    },
    async removeBatchLearner(
      tx: Executor,
      t: string,
      batchId: string,
      membershipId: string,
    ): Promise<Row | null> {
      const r = await tx.execute(
        sql`SELECT lms.batch_learner_remove(${t}::uuid, ${batchId}::uuid, ${membershipId}::uuid) AS j`,
      );
      return (r.rows[0]?.j as Row | null) ?? null;
    },
    async upsertBatchTrainer(
      tx: Executor,
      t: string,
      batchId: string,
      programId: string,
      membershipId: string,
      participation: string,
    ): Promise<void> {
      await tx.execute(sql`INSERT INTO lms.batch_trainers (tenant_id, batch_id, program_id, membership_id, participation)
        VALUES (${t}::uuid, ${batchId}::uuid, ${programId}::uuid, ${membershipId}::uuid, ${participation}::lms.participation_type)
        ON CONFLICT (tenant_id, batch_id, membership_id)
        DO UPDATE SET status = 'active', participation = EXCLUDED.participation`);
    },
    async removeBatchTrainer(
      tx: Executor,
      t: string,
      batchId: string,
      membershipId: string,
    ): Promise<boolean> {
      const r = await tx.execute(sql`UPDATE lms.batch_trainers SET status = 'removed'
        WHERE tenant_id = ${t}::uuid AND batch_id = ${batchId}::uuid AND membership_id = ${membershipId}::uuid AND status = 'active'
        RETURNING 1`);
      if (r.rows.length === 0) return false;
      // the trainer no longer teaches in the program's offerings unless another active trainer row of theirs needs them
      await tx.execute(sql`UPDATE lms.course_participants cp SET status = 'removed', removed_reason = 'manual', updated_at = now()
        WHERE cp.tenant_id = ${t}::uuid AND cp.membership_id = ${membershipId}::uuid AND cp.status = 'active'
          AND cp.participation IN ('instructor', 'assistant') AND cp.source = 'manual' AND cp.by_program
          AND EXISTS (SELECT 1 FROM lms.training_batches b JOIN lms.stage_offerings so
                        ON so.tenant_id = b.tenant_id AND so.program_id = b.program_id
                       WHERE b.tenant_id = cp.tenant_id AND b.id = ${batchId}::uuid AND so.offering_id = cp.offering_id)
          AND NOT EXISTS (SELECT 1 FROM lms.batch_trainers bt JOIN lms.stage_offerings so2
                            ON so2.tenant_id = bt.tenant_id AND so2.program_id = bt.program_id
                           WHERE bt.tenant_id = cp.tenant_id AND bt.membership_id = cp.membership_id AND bt.status = 'active'
                             AND so2.offering_id = cp.offering_id)`);
      return true;
    },
    async listBatchTrainers(tx: Executor, t: string, batchId: string): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT bt.membership_id AS "membershipId", u.display_name AS name, u.email, bt.participation::text AS participation
          FROM lms.batch_trainers bt
          JOIN lms.member_identity u ON u.tenant_id = bt.tenant_id AND u.membership_id = bt.membership_id
         WHERE bt.tenant_id = ${t}::uuid AND bt.batch_id = ${batchId}::uuid AND bt.status = 'active'
         ORDER BY bt.membership_id LIMIT 200`);
      return r.rows;
    },
    /** The class list of a batch; names go through the identity view (an erased member shows only the pseudonym). */
    async listBatchLearners(
      tx: Executor,
      t: string,
      batchId: string,
      limit: number,
      after: string | null,
    ): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT bl.membership_id AS "membershipId", u.display_name AS name, u.email, bl.status, bl.enrolled_at AS "enrolledAt"
          FROM lms.batch_learners bl
          JOIN lms.member_identity u ON u.tenant_id = bl.tenant_id AND u.membership_id = bl.membership_id
         WHERE bl.tenant_id = ${t}::uuid AND bl.batch_id = ${batchId}::uuid AND bl.status = 'active'
           AND (${after}::uuid IS NULL OR bl.membership_id > ${after}::uuid)
         ORDER BY bl.membership_id LIMIT ${limit + 1}`);
      return r.rows;
    },
    // ---- completion evaluation (the definer function decides; the snapshots are append-only)
    async evaluate(
      tx: Executor,
      t: string,
      programId: string,
      membershipId: string,
      now: Date,
    ): Promise<Row> {
      const r = await tx.execute(
        sql`SELECT lms.program_evaluate(${t}::uuid, ${programId}::uuid, ${membershipId}::uuid, ${now.toISOString()}::timestamptz) AS r`,
      );
      return (r.rows[0]?.r ?? { result: 'program_not_found' }) as Row;
    },
    async evaluations(
      tx: Executor,
      t: string,
      programId: string,
      membershipId: string,
      limit: number,
      after: string | null,
    ): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT e.id, e.evaluated_at, e.eligible, e.level, trim_scale(e.overall_num)::text AS num, trim_scale(e.overall_den)::text AS den,
               lms.round_frac(e.overall_num * 100, e.overall_den, 'half_up', 2)::float8 AS percent, e.rules
          FROM lms.program_evaluations e
         WHERE e.tenant_id = ${t}::uuid AND e.program_id = ${programId}::uuid AND e.membership_id = ${membershipId}::uuid
           AND (${after}::uuid IS NULL OR e.id < ${after}::uuid)
         ORDER BY e.id DESC LIMIT ${limit + 1}`);
      return r.rows;
    },
    /** One page of the batch monitor (lms.batch_monitor), in the order of the membership id. `status` filters on the derived columns. */
    async monitor(
      tx: Executor,
      t: string,
      batchId: string,
      now: Date,
      q: { status: string | undefined; after: string | null; limit: number },
    ): Promise<Row[]> {
      const filters: Record<string, SQL> = {
        eligible: sql`m.eligible AND coalesce(m.certificate_status, 'revoked') = 'revoked'`,
        not_eligible: sql`m.evaluation_id IS NOT NULL AND NOT m.eligible`,
        not_evaluated: sql`m.evaluation_id IS NULL`,
        awaiting_platform: sql`m.certificate_status = 'pending_platform'`,
        certified: sql`m.certificate_status = 'issued'`,
        behind: sql`m.behind`,
      };
      const filter = q.status ? (filters[q.status] ?? sql`true`) : sql`true`;
      const r = await tx.execute(sql`
        SELECT m.membership_id AS id, m.display_name AS "displayName", m.email, m.completed_required AS "completedRequired",
               m.total_required AS "totalRequired",
               CASE WHEN m.total_required > 0 THEN lms.round_frac(m.completed_required * 100, m.total_required, 'half_up', 1)::float8 END AS "learningPercent",
               m.behind, m.evaluation_id AS "evaluationId", m.evaluated_at AS "evaluatedAt", m.eligible, m.level,
               CASE WHEN m.overall_den > 0 THEN lms.round_frac(m.overall_num * 100, m.overall_den, 'half_up', 2)::float8 END AS percent,
               m.certificate_id AS "certificateId", m.certificate_status AS "certificateStatus", m.notes::int AS notes
          FROM lms.batch_monitor(${t}::uuid, ${batchId}::uuid, ${now.toISOString()}::timestamptz) m
         WHERE (${filter}) AND (${q.after}::uuid IS NULL OR m.membership_id > ${q.after}::uuid)
         ORDER BY m.membership_id LIMIT ${q.limit + 1}`);
      return r.rows;
    },
    async batchSummary(tx: Executor, t: string, batchId: string, now: Date): Promise<Row> {
      const r = await tx.execute(sql`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE m.evaluation_id IS NULL)::int AS "notEvaluated",
               count(*) FILTER (WHERE m.eligible AND coalesce(m.certificate_status, 'revoked') = 'revoked')::int AS "eligibleToCertify",
               count(*) FILTER (WHERE m.evaluation_id IS NOT NULL AND NOT m.eligible)::int AS "notEligible",
               count(*) FILTER (WHERE m.certificate_status = 'pending_platform')::int AS "awaitingPlatform",
               count(*) FILTER (WHERE m.certificate_status = 'issued')::int AS certified,
               count(*) FILTER (WHERE m.behind)::int AS behind
          FROM lms.batch_monitor(${t}::uuid, ${batchId}::uuid, ${now.toISOString()}::timestamptz) m`);
      const lv = await tx.execute(sql`
        SELECT m.level, count(*)::int AS count
          FROM lms.batch_monitor(${t}::uuid, ${batchId}::uuid, ${now.toISOString()}::timestamptz) m
         WHERE m.certificate_status = 'issued' AND m.level IS NOT NULL
         GROUP BY m.level ORDER BY m.level`);
      return { ...((r.rows[0] ?? {}) as Row), byLevel: lv.rows };
    },
    /** Adds a note about a learner of the program (active or removed from a batch of it); null when the person was never one. */
    async insertIntervention(
      tx: Executor,
      t: string,
      v: {
        id: string;
        programId: string;
        membershipId: string;
        authorUserId: string;
        kind: string;
        note: string;
        followUpOn: string | null;
      },
    ): Promise<{ id: string; createdAt: string } | null> {
      const r = await tx.execute(sql`
        INSERT INTO lms.learner_interventions (id, tenant_id, program_id, membership_id, author_user_id, kind, note, follow_up_on)
        SELECT ${v.id}::uuid, ${t}::uuid, ${v.programId}::uuid, ${v.membershipId}::uuid, ${v.authorUserId}::uuid, ${v.kind}, ${v.note},
               ${v.followUpOn}::date
         WHERE EXISTS (SELECT 1 FROM lms.batch_learners bl
                        WHERE bl.tenant_id = ${t}::uuid AND bl.program_id = ${v.programId}::uuid AND bl.membership_id = ${v.membershipId}::uuid)
        RETURNING id, created_at AS "createdAt"`);
      return (r.rows[0] as { id: string; createdAt: string } | undefined) ?? null;
    },
    async interventions(
      tx: Executor,
      t: string,
      programId: string,
      membershipId: string,
      limit: number,
      after: string | null,
    ): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT i.id, u.display_name AS "authorName", i.kind, i.note, i.follow_up_on::text AS "followUpOn", i.created_at AS "createdAt"
          FROM lms.learner_interventions i
          JOIN lms.member_identity u ON u.tenant_id = i.tenant_id AND u.user_id = i.author_user_id
         WHERE i.tenant_id = ${t}::uuid AND i.program_id = ${programId}::uuid AND i.membership_id = ${membershipId}::uuid
           AND (${after}::uuid IS NULL OR i.id < ${after}::uuid)
         ORDER BY i.id DESC LIMIT ${limit + 1}`);
      return r.rows;
    },
    /** the membership ids of a batch's active learners after a cursor (the batch job walks them in chunks) */
    async batchLearnerIds(
      tx: Executor,
      t: string,
      batchId: string,
      after: string | null,
      limit: number,
    ): Promise<string[]> {
      const r = await tx.execute(sql`SELECT bl.membership_id FROM lms.batch_learners bl
        WHERE bl.tenant_id = ${t}::uuid AND bl.batch_id = ${batchId}::uuid AND bl.status = 'active'
          AND (${after}::uuid IS NULL OR bl.membership_id > ${after}::uuid)
        ORDER BY bl.membership_id LIMIT ${limit}`);
      return r.rows.map((x) => String(x.membership_id));
    },
  };
}
export type ProgramsRepository = ReturnType<typeof createProgramsRepository>;
