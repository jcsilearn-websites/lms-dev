-- Step 15 C.2: leaderboards of one batch or one program of one college. Never across colleges.
--
-- Read from rows a job builds, never from a live sum over the ledger. A change leaves a MARK (append-only, so none is lost to a run that is
-- in progress); the run takes a board's advisory lock 'board:<tenant><kind><board>', removes the marks it saw, rebuilds the board's rows
-- and raises its version. A cached page is used only while the version it was read at is the board's version.
-- A name is shown only for a learner who asked for that (no row = anonymous). Ties: more XP first, then who reached it earlier, then id.

CREATE TABLE lms.leaderboard_prefs (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  membership_id uuid NOT NULL,
  show_name boolean NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, membership_id),
  CONSTRAINT leaderboard_prefs_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE TABLE lms.leaderboard_marks (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  board_kind text NOT NULL CHECK (board_kind IN ('batch', 'program')),
  board_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT lms.uuid_v7(),
  PRIMARY KEY (tenant_id, board_kind, board_id, id)
);
CREATE TABLE lms.leaderboard_state (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  board_kind text NOT NULL CHECK (board_kind IN ('batch', 'program')),
  board_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  refreshed_at timestamptz NOT NULL,
  week_start date NOT NULL,
  PRIMARY KEY (tenant_id, board_kind, board_id)
);
CREATE TABLE lms.leaderboard_rows (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  board_kind text NOT NULL CHECK (board_kind IN ('batch', 'program')),
  board_id uuid NOT NULL,
  period text NOT NULL CHECK (period IN ('week', 'all')),
  rank integer NOT NULL CHECK (rank >= 1),
  membership_id uuid NOT NULL,
  xp integer NOT NULL CHECK (xp >= 0),
  PRIMARY KEY (tenant_id, board_kind, board_id, period, rank),
  CONSTRAINT leaderboard_rows_member_key UNIQUE (tenant_id, board_kind, board_id, period, membership_id),
  CONSTRAINT leaderboard_rows_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX leaderboard_rows_member_idx ON lms.leaderboard_rows (tenant_id, membership_id);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leaderboard_prefs', 'leaderboard_marks', 'leaderboard_state', 'leaderboard_rows'] LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))', t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
GRANT SELECT, INSERT ON lms.leaderboard_prefs TO lms_app;
GRANT UPDATE (show_name, updated_at) ON lms.leaderboard_prefs TO lms_app;
GRANT SELECT ON lms.leaderboard_state, lms.leaderboard_rows TO lms_app;

-- ------------------------------------------------------------------ marks
CREATE FUNCTION lms.leaderboard_mark_member(p_tenant uuid, p_membership uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id)
  SELECT p_tenant, k.kind, k.id
    FROM (SELECT 'batch' AS kind, bl.batch_id AS id FROM lms.batch_learners bl
           WHERE bl.tenant_id = p_tenant AND bl.membership_id = p_membership AND bl.status = 'active'
          UNION
          SELECT 'program', bl.program_id FROM lms.batch_learners bl
           WHERE bl.tenant_id = p_tenant AND bl.membership_id = p_membership AND bl.status = 'active') k
$$;
REVOKE ALL ON FUNCTION lms.leaderboard_mark_member(uuid, uuid) FROM PUBLIC;

CREATE FUNCTION lms.leaderboard_on_rewards()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  PERFORM lms.leaderboard_mark_member(NEW.tenant_id, NEW.membership_id);
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.leaderboard_on_rewards() FROM PUBLIC;
CREATE TRIGGER leaderboard_mark_rewards AFTER INSERT OR UPDATE ON lms.learner_rewards
  FOR EACH ROW EXECUTE FUNCTION lms.leaderboard_on_rewards();

CREATE FUNCTION lms.leaderboard_on_enrolment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id)
  VALUES (NEW.tenant_id, 'batch', NEW.batch_id), (NEW.tenant_id, 'program', NEW.program_id);
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.leaderboard_on_enrolment() FROM PUBLIC;
CREATE TRIGGER leaderboard_mark_enrolment AFTER INSERT OR UPDATE OF status ON lms.batch_learners
  FOR EACH ROW EXECUTE FUNCTION lms.leaderboard_on_enrolment();

-- showing or hiding the name takes effect at once: the boards the person is on get a new version (no cached page survives)
CREATE FUNCTION lms.leaderboard_on_pref()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  UPDATE lms.leaderboard_state s SET version = s.version + 1
   WHERE s.tenant_id = NEW.tenant_id AND (s.board_kind, s.board_id) IN
         (SELECT r.board_kind, r.board_id FROM lms.leaderboard_rows r
           WHERE r.tenant_id = NEW.tenant_id AND r.membership_id = NEW.membership_id);
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.leaderboard_on_pref() FROM PUBLIC;
CREATE TRIGGER leaderboard_pref_changed AFTER INSERT OR UPDATE ON lms.leaderboard_prefs
  FOR EACH ROW EXECUTE FUNCTION lms.leaderboard_on_pref();

-- boards of programs that already have learners are built by the first run
INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id)
SELECT tenant_id, 'batch', batch_id FROM lms.batch_learners WHERE status = 'active' GROUP BY 1, 3
UNION ALL
SELECT tenant_id, 'program', program_id FROM lms.batch_learners WHERE status = 'active' GROUP BY 1, 3;

-- ------------------------------------------------------------------ the run
CREATE FUNCTION lms.leaderboard_rebuild_board(p_tenant uuid, p_kind text, p_board uuid, p_now timestamptz)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  v_week date := date_trunc('week', lms.local_day(p_now, lms.tenant_tz(p_tenant))::timestamp)::date;
  v_program uuid;
  n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('board:' || p_tenant::text || p_kind || p_board::text, 0));
  -- first the marks, then the data: a change committed in between keeps its mark for the next run
  DELETE FROM lms.leaderboard_marks m WHERE m.tenant_id = p_tenant AND m.board_kind = p_kind AND m.board_id = p_board;
  IF p_kind = 'program' THEN v_program := p_board;
  ELSE SELECT b.program_id INTO v_program FROM lms.training_batches b WHERE b.tenant_id = p_tenant AND b.id = p_board;
  END IF;
  DELETE FROM lms.leaderboard_rows r WHERE r.tenant_id = p_tenant AND r.board_kind = p_kind AND r.board_id = p_board;

  WITH offs AS MATERIALIZED (
    SELECT so.offering_id FROM lms.stage_offerings so WHERE so.tenant_id = p_tenant AND so.program_id = v_program),
  members AS MATERIALIZED (
    SELECT bl.membership_id FROM lms.batch_learners bl
      JOIN lms.tenant_memberships tm ON tm.tenant_id = bl.tenant_id AND tm.id = bl.membership_id AND tm.status = 'active'
     WHERE bl.tenant_id = p_tenant AND bl.program_id = v_program AND bl.status = 'active'
       AND (p_kind = 'program' OR bl.batch_id = p_board)
     GROUP BY bl.membership_id),
  sums AS MATERIALIZED (
    SELECT m.membership_id, s.*
      FROM members m
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(l.points), 0)::integer AS all_xp,
               max(l.occurred_at) FILTER (WHERE l.points > 0) AS all_at,
               coalesce(sum(l.points) FILTER (WHERE l.local_day >= v_week AND l.local_day < v_week + 7), 0)::integer AS week_xp,
               max(l.occurred_at) FILTER (WHERE l.points > 0 AND l.local_day >= v_week AND l.local_day < v_week + 7) AS week_at
          FROM lms.xp_ledger l
         WHERE l.tenant_id = p_tenant AND l.membership_id = m.membership_id
           AND (l.program_id = v_program OR (l.program_id IS NULL AND l.offering_id IN (SELECT o.offering_id FROM offs o)))) s),
  ranked AS (
    SELECT 'all' AS period, s.membership_id, s.all_xp AS xp,
           row_number() OVER (ORDER BY s.all_xp DESC, s.all_at ASC NULLS LAST, s.membership_id) AS rank
      FROM sums s
    UNION ALL
    SELECT 'week', s.membership_id, s.week_xp,
           row_number() OVER (ORDER BY s.week_xp DESC, s.week_at ASC NULLS LAST, s.membership_id)
      FROM sums s)
  INSERT INTO lms.leaderboard_rows (tenant_id, board_kind, board_id, period, rank, membership_id, xp)
  SELECT p_tenant, p_kind, p_board, r.period, r.rank, r.membership_id, r.xp FROM ranked r;
  GET DIAGNOSTICS n = ROW_COUNT;

  INSERT INTO lms.leaderboard_state (tenant_id, board_kind, board_id, version, refreshed_at, week_start)
  VALUES (p_tenant, p_kind, p_board, 1, p_now, v_week)
  ON CONFLICT (tenant_id, board_kind, board_id) DO UPDATE
     SET version = lms.leaderboard_state.version + 1, refreshed_at = p_now, week_start = v_week;
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION lms.leaderboard_rebuild_board(uuid, text, uuid, timestamptz) FROM PUBLIC;

CREATE FUNCTION lms.leaderboard_run(p_tenant uuid, p_now timestamptz, p_max integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  b record;
  v_week date := date_trunc('week', lms.local_day(p_now, lms.tenant_tz(p_tenant))::timestamp)::date;
  v_boards integer := 0;
BEGIN
  -- a new week begins without any change to react to
  INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id)
  SELECT s.tenant_id, s.board_kind, s.board_id FROM lms.leaderboard_state s
   WHERE s.tenant_id = p_tenant AND s.week_start < v_week
     AND NOT EXISTS (SELECT 1 FROM lms.leaderboard_marks m
                      WHERE m.tenant_id = s.tenant_id AND m.board_kind = s.board_kind AND m.board_id = s.board_id);
  FOR b IN SELECT DISTINCT m.board_kind, m.board_id FROM lms.leaderboard_marks m WHERE m.tenant_id = p_tenant
            ORDER BY m.board_kind, m.board_id LIMIT least(greatest(p_max, 1), 200)
  LOOP
    PERFORM lms.leaderboard_rebuild_board(p_tenant, b.board_kind, b.board_id, p_now);
    v_boards := v_boards + 1;
  END LOOP;
  RETURN jsonb_build_object('boards', v_boards, 'remaining',
    (SELECT count(*) FROM (SELECT DISTINCT m.board_kind, m.board_id FROM lms.leaderboard_marks m WHERE m.tenant_id = p_tenant) x));
END
$$;
REVOKE ALL ON FUNCTION lms.leaderboard_run(uuid, timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.leaderboard_run(uuid, timestamptz, integer) TO lms_app;

CREATE FUNCTION lms.leaderboard_tenants(p_now timestamptz)
RETURNS TABLE (tenant_id uuid)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = lms, pg_temp
AS $$
  SELECT t.id FROM lms.tenants t
   WHERE t.status = 'active'
     AND (EXISTS (SELECT 1 FROM lms.leaderboard_marks m WHERE m.tenant_id = t.id)
          OR EXISTS (SELECT 1 FROM lms.leaderboard_state s WHERE s.tenant_id = t.id
                       AND s.week_start < date_trunc('week', lms.local_day(p_now, lms.tenant_tz(t.id))::timestamp)::date))
   ORDER BY t.id
$$;
REVOKE ALL ON FUNCTION lms.leaderboard_tenants(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.leaderboard_tenants(timestamptz) TO lms_app;
