-- Step 15 C.4: program and batch analytics, from rollup rows only.
-- A scope is one batch, or a whole program (batch_id = the zero id). A scope is rebuilt whole (delete and insert: running it twice changes
-- nothing), oldest first and a bounded number per run (an interrupted run resumes where it stopped). Every row says when it was computed.
-- The cohort minimum (5 learners) is applied where the rows are read.

CREATE TABLE lms.program_stats (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  learners integer NOT NULL,
  completed integer NOT NULL,
  avg_days_to_complete numeric(8, 1),
  certificates integer NOT NULL,
  xp_total bigint NOT NULL,
  xp_week bigint NOT NULL,
  active_week integer NOT NULL,
  on_streak integer NOT NULL,
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, program_id, batch_id),
  CONSTRAINT program_stats_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE CASCADE
);
CREATE TABLE lms.program_item_stats (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  item_id uuid NOT NULL,
  completed integer NOT NULL,
  PRIMARY KEY (tenant_id, program_id, batch_id, item_id),
  CONSTRAINT program_item_stats_scope_fk FOREIGN KEY (tenant_id, program_id, batch_id)
    REFERENCES lms.program_stats (tenant_id, program_id, batch_id) ON DELETE CASCADE
);
CREATE TABLE lms.program_skill_stats (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  num numeric NOT NULL,
  den numeric NOT NULL,
  with_evidence integer NOT NULL,
  below_target integer NOT NULL,
  PRIMARY KEY (tenant_id, program_id, batch_id, skill_id),
  CONSTRAINT program_skill_stats_scope_fk FOREIGN KEY (tenant_id, program_id, batch_id)
    REFERENCES lms.program_stats (tenant_id, program_id, batch_id) ON DELETE CASCADE
);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['program_stats', 'program_item_stats', 'program_skill_stats'] LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))', t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
GRANT SELECT ON lms.program_stats, lms.program_item_stats, lms.program_skill_stats TO lms_app;

CREATE FUNCTION lms.program_stats_scope(p_tenant uuid, p_program uuid, p_batch uuid, p_now timestamptz)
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
                                 xp_week, active_week, on_streak, computed_at)
  SELECT p_tenant, p_program, p_batch, count(*), count(completed_at),
         round(avg(greatest(extract(epoch FROM completed_at - enrolled_at), 0) / 86400.0), 1),
         count(*) FILTER (WHERE certified), coalesce(sum(xp), 0), coalesce(sum(xp_week), 0),
         count(*) FILTER (WHERE active), count(*) FILTER (WHERE streak), p_now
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
REVOKE ALL ON FUNCTION lms.program_stats_scope(uuid, uuid, uuid, timestamptz) FROM PUBLIC;

-- every batch and program whose numbers are missing or older than p_max_age, oldest first
CREATE FUNCTION lms.program_stats_due(p_tenant uuid, p_now timestamptz, p_max_age integer)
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
$$;
REVOKE ALL ON FUNCTION lms.program_stats_due(uuid, timestamptz, integer) FROM PUBLIC;

CREATE FUNCTION lms.program_stats_run(p_tenant uuid, p_now timestamptz, p_max_age integer, p_max integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN SELECT d.program_id, d.batch_id FROM lms.program_stats_due(p_tenant, p_now, p_max_age) d
            ORDER BY d.computed_at NULLS FIRST, d.program_id, d.batch_id LIMIT least(greatest(p_max, 1), 200)
  LOOP
    PERFORM lms.program_stats_scope(p_tenant, r.program_id, r.batch_id, p_now);
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('scopes', n, 'remaining',
           (SELECT count(*) FROM lms.program_stats_due(p_tenant, p_now, p_max_age)));
END
$$;
REVOKE ALL ON FUNCTION lms.program_stats_run(uuid, timestamptz, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.program_stats_run(uuid, timestamptz, integer, integer) TO lms_app;

CREATE FUNCTION lms.program_stats_tenants()
RETURNS TABLE (tenant_id uuid)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = lms, pg_temp
AS $$
  SELECT t.id FROM lms.tenants t
   WHERE t.status = 'active' AND EXISTS (SELECT 1 FROM lms.training_batches b WHERE b.tenant_id = t.id)
   ORDER BY t.id
$$;
REVOKE ALL ON FUNCTION lms.program_stats_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.program_stats_tenants() TO lms_app;
