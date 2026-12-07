-- Step 15 D (hardening of Part C).
-- 1. Composite tenant foreign keys for every Part C reference that had none, so the DATABASE refuses a reference into another college.
--    Orphans are removed first and counted (a WARNING per table). Each key is added NOT VALID and validated by its own statement.
-- 2. A member who is no longer active disappears from boards and program numbers when they are read, not only after the next run.

-- ------------------------------------------------------------------ orphans first
DO $$
DECLARE
  n bigint;
  k text;
BEGIN
  -- the ledger is history: the row (and its points) stays, only a reference that points nowhere is cleared
  ALTER TABLE lms.xp_ledger DISABLE TRIGGER xp_ledger_immutable;
  UPDATE lms.xp_ledger x SET offering_id = NULL WHERE x.offering_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM lms.course_offerings o WHERE o.tenant_id = x.tenant_id AND o.id = x.offering_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE WARNING 'orphans xp_ledger.offering_id: %', n;
  UPDATE lms.xp_ledger x SET program_id = NULL WHERE x.program_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM lms.training_programs p WHERE p.tenant_id = x.tenant_id AND p.id = x.program_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE WARNING 'orphans xp_ledger.program_id: %', n;
  ALTER TABLE lms.xp_ledger ENABLE TRIGGER xp_ledger_immutable;

  -- the rest is a queue or derived data: the row goes, a later change or run writes it again
  DELETE FROM lms.xp_events x WHERE
        (x.offering_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM lms.course_offerings o WHERE o.tenant_id = x.tenant_id AND o.id = x.offering_id))
     OR (x.program_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM lms.training_programs p WHERE p.tenant_id = x.tenant_id AND p.id = x.program_id));
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE WARNING 'orphans xp_events: %', n;
  FOREACH k IN ARRAY ARRAY['leaderboard_marks', 'leaderboard_state', 'leaderboard_rows'] LOOP
    EXECUTE format($q$DELETE FROM lms.%I x WHERE
        (x.board_kind = 'batch' AND NOT EXISTS (SELECT 1 FROM lms.training_batches b WHERE b.tenant_id = x.tenant_id AND b.id = x.board_id))
     OR (x.board_kind = 'program' AND NOT EXISTS (SELECT 1 FROM lms.training_programs p WHERE p.tenant_id = x.tenant_id AND p.id = x.board_id))$q$, k);
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE WARNING 'orphans %: %', k, n;
  END LOOP;
  DELETE FROM lms.program_stats x WHERE x.batch_id <> '00000000-0000-0000-0000-000000000000'
     AND NOT EXISTS (SELECT 1 FROM lms.training_batches b WHERE b.tenant_id = x.tenant_id AND b.program_id = x.program_id AND b.id = x.batch_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE WARNING 'orphans program_stats: %', n;
  DELETE FROM lms.program_item_stats x WHERE NOT EXISTS (SELECT 1 FROM lms.content_items i WHERE i.tenant_id = x.tenant_id AND i.id = x.item_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE WARNING 'orphans program_item_stats: %', n;
  DELETE FROM lms.program_skill_stats x WHERE NOT EXISTS (SELECT 1 FROM lms.skills s WHERE s.tenant_id = x.tenant_id AND s.id = x.skill_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE WARNING 'orphans program_skill_stats: %', n;
  DELETE FROM lms.diagnostic_scores x WHERE
        NOT EXISTS (SELECT 1 FROM lms.training_programs p WHERE p.tenant_id = x.tenant_id AND p.id = x.program_id)
     OR NOT EXISTS (SELECT 1 FROM lms.skills s WHERE s.tenant_id = x.tenant_id AND s.id = x.skill_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE WARNING 'orphans diagnostic_scores: %', n;
END
$$;

-- ------------------------------------------------------------------ a board id is a batch or a program: two derived columns carry the key
ALTER TABLE lms.leaderboard_marks
  ADD COLUMN batch_ref uuid GENERATED ALWAYS AS (CASE WHEN board_kind = 'batch' THEN board_id END) STORED,
  ADD COLUMN program_ref uuid GENERATED ALWAYS AS (CASE WHEN board_kind = 'program' THEN board_id END) STORED;
ALTER TABLE lms.leaderboard_state
  ADD COLUMN batch_ref uuid GENERATED ALWAYS AS (CASE WHEN board_kind = 'batch' THEN board_id END) STORED,
  ADD COLUMN program_ref uuid GENERATED ALWAYS AS (CASE WHEN board_kind = 'program' THEN board_id END) STORED;
ALTER TABLE lms.leaderboard_rows
  ADD COLUMN batch_ref uuid GENERATED ALWAYS AS (CASE WHEN board_kind = 'batch' THEN board_id END) STORED,
  ADD COLUMN program_ref uuid GENERATED ALWAYS AS (CASE WHEN board_kind = 'program' THEN board_id END) STORED;
-- the zero id of program_stats means "the whole program": no batch to point at
ALTER TABLE lms.program_stats
  ADD COLUMN batch_ref uuid GENERATED ALWAYS AS (nullif(batch_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED;

ALTER TABLE lms.xp_events ADD CONSTRAINT xp_events_offering_fk FOREIGN KEY (tenant_id, offering_id)
  REFERENCES lms.course_offerings (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.xp_events ADD CONSTRAINT xp_events_program_fk FOREIGN KEY (tenant_id, program_id)
  REFERENCES lms.training_programs (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.xp_ledger ADD CONSTRAINT xp_ledger_offering_fk FOREIGN KEY (tenant_id, offering_id)
  REFERENCES lms.course_offerings (tenant_id, id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE lms.xp_ledger ADD CONSTRAINT xp_ledger_program_fk FOREIGN KEY (tenant_id, program_id)
  REFERENCES lms.training_programs (tenant_id, id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE lms.leaderboard_marks ADD CONSTRAINT leaderboard_marks_batch_fk FOREIGN KEY (tenant_id, batch_ref)
  REFERENCES lms.training_batches (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.leaderboard_marks ADD CONSTRAINT leaderboard_marks_program_fk FOREIGN KEY (tenant_id, program_ref)
  REFERENCES lms.training_programs (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.leaderboard_state ADD CONSTRAINT leaderboard_state_batch_fk FOREIGN KEY (tenant_id, batch_ref)
  REFERENCES lms.training_batches (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.leaderboard_state ADD CONSTRAINT leaderboard_state_program_fk FOREIGN KEY (tenant_id, program_ref)
  REFERENCES lms.training_programs (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.leaderboard_rows ADD CONSTRAINT leaderboard_rows_batch_fk FOREIGN KEY (tenant_id, batch_ref)
  REFERENCES lms.training_batches (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.leaderboard_rows ADD CONSTRAINT leaderboard_rows_program_fk FOREIGN KEY (tenant_id, program_ref)
  REFERENCES lms.training_programs (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.program_stats ADD CONSTRAINT program_stats_batch_fk FOREIGN KEY (tenant_id, program_id, batch_ref)
  REFERENCES lms.training_batches (tenant_id, program_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.program_item_stats ADD CONSTRAINT program_item_stats_item_fk FOREIGN KEY (tenant_id, item_id)
  REFERENCES lms.content_items (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.program_skill_stats ADD CONSTRAINT program_skill_stats_skill_fk FOREIGN KEY (tenant_id, skill_id)
  REFERENCES lms.skills (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.diagnostic_scores ADD CONSTRAINT diagnostic_scores_program_fk FOREIGN KEY (tenant_id, program_id)
  REFERENCES lms.training_programs (tenant_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE lms.diagnostic_scores ADD CONSTRAINT diagnostic_scores_skill_fk FOREIGN KEY (tenant_id, skill_id)
  REFERENCES lms.skills (tenant_id, id) ON DELETE CASCADE NOT VALID;

ALTER TABLE lms.xp_events VALIDATE CONSTRAINT xp_events_offering_fk;
ALTER TABLE lms.xp_events VALIDATE CONSTRAINT xp_events_program_fk;
ALTER TABLE lms.xp_ledger VALIDATE CONSTRAINT xp_ledger_offering_fk;
ALTER TABLE lms.xp_ledger VALIDATE CONSTRAINT xp_ledger_program_fk;
ALTER TABLE lms.leaderboard_marks VALIDATE CONSTRAINT leaderboard_marks_batch_fk;
ALTER TABLE lms.leaderboard_marks VALIDATE CONSTRAINT leaderboard_marks_program_fk;
ALTER TABLE lms.leaderboard_state VALIDATE CONSTRAINT leaderboard_state_batch_fk;
ALTER TABLE lms.leaderboard_state VALIDATE CONSTRAINT leaderboard_state_program_fk;
ALTER TABLE lms.leaderboard_rows VALIDATE CONSTRAINT leaderboard_rows_batch_fk;
ALTER TABLE lms.leaderboard_rows VALIDATE CONSTRAINT leaderboard_rows_program_fk;
ALTER TABLE lms.program_stats VALIDATE CONSTRAINT program_stats_batch_fk;
ALTER TABLE lms.program_item_stats VALIDATE CONSTRAINT program_item_stats_item_fk;
ALTER TABLE lms.program_skill_stats VALIDATE CONSTRAINT program_skill_stats_skill_fk;
ALTER TABLE lms.diagnostic_scores VALIDATE CONSTRAINT diagnostic_scores_program_fk;
ALTER TABLE lms.diagnostic_scores VALIDATE CONSTRAINT diagnostic_scores_skill_fk;

-- a delete of the parent must not scan the child
CREATE INDEX xp_events_offering_idx ON lms.xp_events (tenant_id, offering_id) WHERE offering_id IS NOT NULL;
CREATE INDEX xp_ledger_offering_idx ON lms.xp_ledger (tenant_id, offering_id) WHERE offering_id IS NOT NULL;
CREATE INDEX xp_ledger_program_idx ON lms.xp_ledger (tenant_id, program_id) WHERE program_id IS NOT NULL;
CREATE INDEX program_item_stats_item_idx ON lms.program_item_stats (tenant_id, item_id);
CREATE INDEX program_skill_stats_skill_idx ON lms.program_skill_stats (tenant_id, skill_id);
CREATE INDEX diagnostic_scores_skill_idx ON lms.diagnostic_scores (tenant_id, skill_id);

-- ------------------------------------------------------------------ boards: a status change asks for a rebuild (ranks close up)
-- Only a MARK is inserted: no row a running rebuild holds is locked here. The read itself filters on the status.
CREATE FUNCTION lms.leaderboard_on_membership()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  PERFORM lms.leaderboard_mark_member(NEW.tenant_id, NEW.id);
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.leaderboard_on_membership() FROM PUBLIC;
CREATE TRIGGER leaderboard_mark_membership AFTER UPDATE OF status ON lms.tenant_memberships
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION lms.leaderboard_on_membership();

-- ------------------------------------------------------------------ program numbers remember whom they counted
-- Rows made before this migration do not know: they are derived data, the next run builds them again.
DELETE FROM lms.program_stats;
ALTER TABLE lms.program_stats ADD COLUMN member_ids uuid[] NOT NULL DEFAULT '{}';

-- how many of these members are no longer active (one primary-key probe each)
CREATE FUNCTION lms.cohort_inactive(p_tenant uuid, p_ids uuid[])
RETURNS integer LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT count(*)::integer
    FROM unnest(p_ids) m(id)
    CROSS JOIN LATERAL (SELECT 1 FROM lms.tenant_memberships tm
                         WHERE tm.id = m.id AND tm.tenant_id = p_tenant AND tm.status <> 'active' OFFSET 0) gone
$$;
REVOKE ALL ON FUNCTION lms.cohort_inactive(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.cohort_inactive(uuid, uuid[]) TO lms_app;

CREATE OR REPLACE FUNCTION lms.program_stats_scope(p_tenant uuid, p_program uuid, p_batch uuid, p_now timestamptz)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  v_all constant uuid := '00000000-0000-0000-0000-000000000000';
  v_today date := lms.local_day(p_now, lms.tenant_tz(p_tenant));
  v_members uuid[];
  v_enrolled timestamptz[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('pstats:' || p_tenant::text || p_program::text || p_batch::text, 0));
  SELECT coalesce(array_agg(x.membership_id), '{}'), coalesce(array_agg(x.enrolled_at), '{}') INTO v_members, v_enrolled FROM (
    SELECT bl.membership_id, min(bl.enrolled_at) AS enrolled_at FROM lms.batch_learners bl
      JOIN lms.tenant_memberships tm ON tm.tenant_id = bl.tenant_id AND tm.id = bl.membership_id AND tm.status = 'active'
     WHERE bl.tenant_id = p_tenant AND bl.program_id = p_program AND bl.status = 'active' AND (p_batch = v_all OR bl.batch_id = p_batch)
     GROUP BY bl.membership_id) x;

  -- the children go with it (ON DELETE CASCADE)
  DELETE FROM lms.program_stats s WHERE s.tenant_id = p_tenant AND s.program_id = p_program AND s.batch_id = p_batch;

  WITH offs AS MATERIALIZED (
    SELECT so.offering_id FROM lms.stage_offerings so WHERE so.tenant_id = p_tenant AND so.program_id = p_program),
  per AS MATERIALIZED (
    SELECT m.membership_id, m.enrolled_at,
           least((SELECT min(e.evaluated_at) FROM lms.program_evaluations e
                   WHERE e.tenant_id = p_tenant AND e.program_id = p_program AND e.membership_id = m.membership_id AND e.eligible),
                 c.issued_at) AS completed_at,
           c.issued_at IS NOT NULL AS certified, x.xp, x.xp_week, x.active,
           coalesce(lms.streak_current(r.streak_run, r.last_active_day, r.last_bridge_day, v_today) > 0, false) AS streak
      FROM unnest(v_members, v_enrolled) m(membership_id, enrolled_at)
      LEFT JOIN LATERAL (SELECT min(ct.issued_at) AS issued_at FROM lms.certificates ct
                          WHERE ct.tenant_id = p_tenant AND ct.membership_id = m.membership_id AND ct.program_id = p_program
                            AND ct.status = 'issued') c ON true
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(l.points), 0) AS xp,
               coalesce(sum(l.points) FILTER (WHERE l.local_day > v_today - 7), 0) AS xp_week,
               coalesce(bool_or(l.local_day > v_today - 7), false) AS active
          FROM lms.xp_ledger l
         WHERE l.tenant_id = p_tenant AND l.membership_id = m.membership_id
           AND (l.program_id = p_program OR (l.program_id IS NULL AND l.offering_id IN (SELECT o.offering_id FROM offs o)))) x
      LEFT JOIN lms.learner_rewards r ON r.tenant_id = p_tenant AND r.membership_id = m.membership_id)
  INSERT INTO lms.program_stats (tenant_id, program_id, batch_id, learners, completed, avg_days_to_complete, certificates, xp_total,
                                 xp_week, active_week, on_streak, computed_at, member_ids)
  SELECT p_tenant, p_program, p_batch, count(*), count(completed_at),
         round(avg(greatest(extract(epoch FROM completed_at - enrolled_at), 0) / 86400.0), 1),
         count(*) FILTER (WHERE certified), coalesce(sum(xp), 0), coalesce(sum(xp_week), 0),
         count(*) FILTER (WHERE active), count(*) FILTER (WHERE streak), p_now, v_members
    FROM per;

  -- drop-off: of the program's published items, how many of the learners completed each
  WITH items AS MATERIALIZED (
    SELECT i.id, i.offering_id FROM lms.stage_offerings so
      CROSS JOIN LATERAL (SELECT x.id, x.offering_id FROM lms.content_items x
                           WHERE x.tenant_id = p_tenant AND x.offering_id = so.offering_id AND x.published AND x.deleted_at IS NULL
                          OFFSET 0) i
     WHERE so.tenant_id = p_tenant AND so.program_id = p_program),
  parts AS MATERIALIZED (
    SELECT cp.id AS participant_id
      FROM lms.stage_offerings so
      CROSS JOIN unnest(v_members) m(membership_id)
      CROSS JOIN LATERAL (SELECT p.id FROM lms.course_participants p
                           WHERE p.tenant_id = p_tenant AND p.offering_id = so.offering_id
                             AND p.membership_id >= m.membership_id AND p.membership_id <= m.membership_id AND p.participation = 'learner'
                           ORDER BY p.membership_id OFFSET 0) cp
     WHERE so.tenant_id = p_tenant AND so.program_id = p_program),
  done AS (
    SELECT ip.item_id, count(*)::integer AS n
      FROM parts pt
      CROSS JOIN LATERAL (SELECT x.item_id FROM lms.item_progress x
                           WHERE x.tenant_id = p_tenant AND x.participant_id = pt.participant_id AND x.status = 'completed' OFFSET 0) ip
     GROUP BY ip.item_id)
  INSERT INTO lms.program_item_stats (tenant_id, program_id, batch_id, item_id, completed)
  SELECT p_tenant, p_program, p_batch, i.id, coalesce(d.n, 0) FROM items i LEFT JOIN done d ON d.item_id = i.id;

  INSERT INTO lms.program_skill_stats (tenant_id, program_id, batch_id, skill_id, num, den, with_evidence, below_target)
  SELECT p_tenant, p_program, p_batch, ps.skill_id,
         coalesce(round(sum(s.num) FILTER (WHERE s.den > 0), 12), 0), coalesce(sum(s.den) FILTER (WHERE s.den > 0), 0),
         count(*) FILTER (WHERE s.den > 0),
         count(*) FILTER (WHERE s.den > 0 AND s.num * 100 < coalesce(ps.min_percent,
                                  (lms.recommendation_settings(p_tenant) ->> 'targetPercent')::numeric) * s.den)
    FROM lms.program_skills ps
    LEFT JOIN lms.learner_skill_scores s ON s.tenant_id = ps.tenant_id AND s.program_id = ps.program_id AND s.skill_id = ps.skill_id
                                        AND s.membership_id = ANY (v_members)
   WHERE ps.tenant_id = p_tenant AND ps.program_id = p_program
   GROUP BY ps.skill_id;
END
$$;

-- missing, old, or counting somebody who is no longer active
CREATE OR REPLACE FUNCTION lms.program_stats_due(p_tenant uuid, p_now timestamptz, p_max_age integer)
RETURNS TABLE (program_id uuid, batch_id uuid, computed_at timestamptz)
LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT x.program_id, x.batch_id, s.computed_at
    FROM (SELECT b.program_id, b.id AS batch_id FROM lms.training_batches b WHERE b.tenant_id = p_tenant
          UNION ALL
          SELECT DISTINCT b.program_id, '00000000-0000-0000-0000-000000000000'::uuid FROM lms.training_batches b
           WHERE b.tenant_id = p_tenant) x
    LEFT JOIN lms.program_stats s ON s.tenant_id = p_tenant AND s.program_id = x.program_id AND s.batch_id = x.batch_id
   WHERE s.computed_at IS NULL OR s.computed_at <= p_now - make_interval(secs => p_max_age)
      OR lms.cohort_inactive(p_tenant, s.member_ids) > 0
$$;
