-- Step 15 C.1 (ADR 0030): XP, streaks and badges.
--
-- A completion that already exists (an item completed, an assessment passed, a program milestone, a certificate) leaves an EVENT in the
-- transaction of the change. The worker turns events into rows of the append-only LEDGER: one row per (learner, source type, source id),
-- ever, so a retry or a replay cannot award twice and a repeated item earns nothing. Totals, streaks and badges are DERIVED from the ledger
-- and can be rebuilt from it. Every day is the COLLEGE-LOCAL day of the event; every time decision takes p_now.
--
-- Lock order: the learner's advisory lock 'rewards:<tenant><membership>' -> xp_events rows -> learner_rewards row. Several learners are
-- taken in membership order. The erasure core takes the same advisory lock after its own request and membership locks.

CREATE TABLE lms.xp_events (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  membership_id uuid NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('item', 'assessment', 'milestone', 'certificate')),
  source_id uuid NOT NULL,
  offering_id uuid,
  program_id uuid,
  occurred_at timestamptz NOT NULL,
  -- an assessment whose result the learner may not see yet is looked at again later: XP must not tell a mark before its release
  not_before timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, membership_id, source_type, source_id),
  CONSTRAINT xp_events_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX xp_events_due_idx ON lms.xp_events (tenant_id, not_before, membership_id);

CREATE TABLE lms.xp_ledger (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  membership_id uuid NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('item', 'assessment', 'milestone', 'certificate')),
  source_id uuid NOT NULL,
  offering_id uuid,
  program_id uuid,
  -- 0 when the day's cap was reached: the event is still recorded, so it can never be awarded later
  points integer NOT NULL CHECK (points BETWEEN 0 AND 100000),
  occurred_at timestamptz NOT NULL,
  local_day date NOT NULL,
  awarded_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT xp_ledger_source_key UNIQUE (tenant_id, membership_id, source_type, source_id),
  CONSTRAINT xp_ledger_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX xp_ledger_member_day_idx ON lms.xp_ledger (tenant_id, membership_id, local_day);
CREATE INDEX xp_ledger_member_recent_idx ON lms.xp_ledger (tenant_id, membership_id, id DESC);

CREATE TABLE lms.learner_rewards (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  membership_id uuid NOT NULL,
  total_xp integer NOT NULL,
  items_completed integer NOT NULL,
  assessments_passed integer NOT NULL,
  milestones integer NOT NULL,
  certificates integer NOT NULL,
  -- the run of days that ends on last_active_day; whether it is still alive depends on the day it is read
  streak_run integer NOT NULL,
  longest_streak integer NOT NULL,
  last_active_day date NOT NULL,
  -- the last day on which a missed day was forgiven (the next forgiveness needs 7 days between)
  last_bridge_day date,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, membership_id),
  CONSTRAINT learner_rewards_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE lms.badges (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  key text NOT NULL CHECK (key ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 300),
  metric text NOT NULL CHECK (metric IN ('total_xp', 'items_completed', 'assessments_passed', 'milestones', 'certificates', 'longest_streak')),
  threshold integer NOT NULL CHECK (threshold BETWEEN 1 AND 10000000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT badges_key_key UNIQUE (tenant_id, key)
);

CREATE TABLE lms.learner_badges (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  membership_id uuid NOT NULL,
  badge_id uuid NOT NULL,
  awarded_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, membership_id, badge_id),
  CONSTRAINT learner_badges_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT learner_badges_badge_fk FOREIGN KEY (tenant_id, badge_id) REFERENCES lms.badges (tenant_id, id) ON DELETE RESTRICT
);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['xp_events', 'xp_ledger', 'learner_rewards', 'badges', 'learner_badges'] LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))', t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
-- the ledger and everything derived from it is written only by the definer functions below; events have no reader but the worker
GRANT SELECT ON lms.xp_ledger, lms.learner_rewards, lms.learner_badges TO lms_app;
GRANT SELECT, INSERT ON lms.badges TO lms_app;
GRANT UPDATE (name, description, threshold, status) ON lms.badges TO lms_app;

-- append-only for EVERYONE; the one way out is the erasure of that person, while its request is executing
CREATE FUNCTION lms.xp_ledger_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = lms, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM lms.erasure_requests e
        WHERE e.tenant_id = OLD.tenant_id AND e.membership_id = OLD.membership_id AND e.status = 'executing') THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'the XP ledger is append-only' USING ERRCODE = 'check_violation', CONSTRAINT = 'xp_ledger_immutable';
END
$$;
REVOKE ALL ON FUNCTION lms.xp_ledger_guard() FROM PUBLIC;
CREATE TRIGGER xp_ledger_immutable BEFORE UPDATE OR DELETE ON lms.xp_ledger
  FOR EACH ROW EXECUTE FUNCTION lms.xp_ledger_guard();

-- ------------------------------------------------------------------ the rules are data
CREATE FUNCTION lms.reward_settings(p_tenant uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT '{"itemPoints":10,"assessmentPoints":50,"milestonePoints":100,"certificatePoints":500,"dailyCap":300}'::jsonb
         || coalesce((SELECT s.value FROM lms.tenant_settings s WHERE s.tenant_id = p_tenant AND s.key = 'rewards'), '{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION lms.reward_settings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.reward_settings(uuid) TO lms_app;

-- a college that has no badge at all gets the starting set (rows it can rename, re-threshold or archive)
CREATE FUNCTION lms.badge_defaults(p_tenant uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  INSERT INTO lms.badges (tenant_id, id, key, name, description, metric, threshold)
  SELECT p_tenant, lms.uuid_v7(), d.key, d.name, d.description, d.metric, d.threshold
    FROM (VALUES
      ('first-step', 'First step', 'Completed the first item', 'items_completed', 1),
      ('steady-learner', 'Steady learner', 'Completed 25 items', 'items_completed', 25),
      ('passed-five', 'Five passed', 'Passed 5 assessments', 'assessments_passed', 5),
      ('week-streak', 'Seven days', 'Learned on 7 days in a row', 'longest_streak', 7),
      ('thousand-xp', '1,000 XP', 'Earned 1,000 XP', 'total_xp', 1000),
      ('certified', 'Certified', 'Earned a certificate', 'certificates', 1)
    ) d(key, name, description, metric, threshold)
   WHERE NOT EXISTS (SELECT 1 FROM lms.badges b WHERE b.tenant_id = p_tenant)
  ON CONFLICT (tenant_id, key) DO NOTHING
$$;
REVOKE ALL ON FUNCTION lms.badge_defaults(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.badge_defaults(uuid) TO lms_app;

-- ------------------------------------------------------------------ events (written in the transaction of the change)
CREATE FUNCTION lms.xp_note(p_tenant uuid, p_membership uuid, p_type text, p_source uuid, p_offering uuid, p_program uuid, p_at timestamptz)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  INSERT INTO lms.xp_events (tenant_id, membership_id, source_type, source_id, offering_id, program_id, occurred_at, not_before)
  SELECT p_tenant, p_membership, p_type, p_source, p_offering, p_program, p_at, p_at
   WHERE NOT EXISTS (SELECT 1 FROM lms.xp_ledger l WHERE l.tenant_id = p_tenant AND l.membership_id = p_membership
                        AND l.source_type = p_type AND l.source_id = p_source)
  -- a result changed or was released while the event waits: look again now, the day stays the one of the work
  ON CONFLICT (tenant_id, membership_id, source_type, source_id) DO UPDATE SET not_before = EXCLUDED.not_before
$$;
REVOKE ALL ON FUNCTION lms.xp_note(uuid, uuid, text, uuid, uuid, uuid, timestamptz) FROM PUBLIC;

CREATE FUNCTION lms.xp_on_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_member uuid;
  v_at timestamptz := coalesce(NEW.completed_at, now());
  s record;
BEGIN
  SELECT cp.membership_id INTO v_member FROM lms.course_participants cp
   WHERE cp.tenant_id = NEW.tenant_id AND cp.id = NEW.participant_id AND cp.participation = 'learner';
  IF v_member IS NULL THEN RETURN NULL; END IF;
  PERFORM lms.xp_note(NEW.tenant_id, v_member, 'item', NEW.item_id, NEW.offering_id, NULL, v_at);
  FOR s IN SELECT st.id, st.program_id FROM lms.stage_offerings so
             JOIN lms.training_stages st ON st.tenant_id = so.tenant_id AND st.id = so.stage_id AND st.milestone_item_id = NEW.item_id
             JOIN lms.batch_learners bl ON bl.tenant_id = so.tenant_id AND bl.program_id = so.program_id
                                       AND bl.membership_id = v_member AND bl.status = 'active'
            WHERE so.tenant_id = NEW.tenant_id AND so.offering_id = NEW.offering_id
            GROUP BY st.id, st.program_id
  LOOP
    PERFORM lms.xp_note(NEW.tenant_id, v_member, 'milestone', s.id, NEW.offering_id, s.program_id, v_at);
  END LOOP;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.xp_on_progress() FROM PUBLIC;
CREATE TRIGGER xp_progress_new AFTER INSERT ON lms.item_progress
  FOR EACH ROW WHEN (NEW.status = 'completed') EXECUTE FUNCTION lms.xp_on_progress();
CREATE TRIGGER xp_progress_done AFTER UPDATE OF status ON lms.item_progress
  FOR EACH ROW WHEN (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed') EXECUTE FUNCTION lms.xp_on_progress();

CREATE FUNCTION lms.xp_on_attempt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_member uuid;
BEGIN
  SELECT cp.membership_id INTO v_member FROM lms.course_participants cp
   WHERE cp.tenant_id = NEW.tenant_id AND cp.id = NEW.participant_id AND cp.participation = 'learner';
  IF v_member IS NULL THEN RETURN NULL; END IF;
  PERFORM lms.xp_note(NEW.tenant_id, v_member, 'assessment', NEW.assessment_item_id, NEW.offering_id, NULL,
                      coalesce(NEW.submitted_at, now()));
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.xp_on_attempt() FROM PUBLIC;
CREATE TRIGGER xp_attempt_graded AFTER UPDATE OF status, score, released_at ON lms.attempts
  FOR EACH ROW WHEN (NEW.status = 'graded') EXECUTE FUNCTION lms.xp_on_attempt();

CREATE FUNCTION lms.xp_on_certificate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  PERFORM lms.xp_note(NEW.tenant_id, NEW.membership_id, 'certificate', NEW.program_id, NULL, NEW.program_id,
                      coalesce(NEW.platform_approved_at, NEW.issued_at));
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.xp_on_certificate() FROM PUBLIC;
CREATE TRIGGER xp_certificate_new AFTER INSERT ON lms.certificates
  FOR EACH ROW WHEN (NEW.status = 'issued') EXECUTE FUNCTION lms.xp_on_certificate();
CREATE TRIGGER xp_certificate_approved AFTER UPDATE OF status ON lms.certificates
  FOR EACH ROW WHEN (NEW.status = 'issued' AND OLD.status IS DISTINCT FROM 'issued') EXECUTE FUNCTION lms.xp_on_certificate();

-- ------------------------------------------------------------------ was the assessment passed, and may the learner know it?
-- 'award': a passing attempt whose result the learner can see; 'wait': passing but not visible yet; 'drop': nothing passes
-- (a later grade, regrade or release writes the event again). The pass mark is the college's (analytics settings).
CREATE FUNCTION lms.xp_assessment_verdict(p_tenant uuid, p_membership uuid, p_item uuid, p_pass numeric, p_now timestamptz)
RETURNS text LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT CASE WHEN bool_or(v.visible) THEN 'award' WHEN count(*) > 0 THEN 'wait' ELSE 'drop' END
    FROM (SELECT CASE s.results_visibility
                   WHEN 'immediate' THEN true
                   WHEN 'after_close' THEN s.closes_at IS NOT NULL AND p_now >= greatest(s.closes_at, coalesce(acc.extended_close_at, s.closes_at))
                   ELSE a.released_at IS NOT NULL END AS visible
            FROM lms.assessments s
            JOIN lms.course_participants cp ON cp.tenant_id = s.tenant_id AND cp.offering_id = s.offering_id
                                           AND cp.membership_id = p_membership AND cp.participation = 'learner'
            JOIN lms.attempts a ON a.tenant_id = s.tenant_id AND a.assessment_item_id = s.item_id AND a.participant_id = cp.id
                               AND a.status = 'graded' AND a.max_score > 0 AND a.score * 100 >= p_pass * a.max_score
            LEFT JOIN lms.assessment_accommodations acc ON acc.tenant_id = s.tenant_id AND acc.assessment_item_id = s.item_id
                                                       AND acc.participant_id = cp.id
           WHERE s.tenant_id = p_tenant AND s.item_id = p_item) v
$$;
REVOKE ALL ON FUNCTION lms.xp_assessment_verdict(uuid, uuid, uuid, numeric, timestamptz) FROM PUBLIC;

-- ------------------------------------------------------------------ derived numbers of ONE learner, from the ledger alone
-- Streak: consecutive college-local days with a ledger row. ONE missed day is forgiven when no other missed day was forgiven (or could
-- have been) in the 7 days before it; two missed days in a row end the run.
CREATE FUNCTION lms.reward_recompute(p_tenant uuid, p_membership uuid, p_now timestamptz)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
BEGIN
  WITH totals AS (
    SELECT coalesce(sum(l.points), 0)::integer AS xp,
           count(*) FILTER (WHERE l.source_type = 'item')::integer AS items,
           count(*) FILTER (WHERE l.source_type = 'assessment')::integer AS passed,
           count(*) FILTER (WHERE l.source_type = 'milestone')::integer AS milestones,
           count(*) FILTER (WHERE l.source_type = 'certificate')::integer AS certificates,
           count(*) AS n
      FROM lms.xp_ledger l WHERE l.tenant_id = p_tenant AND l.membership_id = p_membership),
  days AS (
    SELECT DISTINCT l.local_day AS day FROM lms.xp_ledger l WHERE l.tenant_id = p_tenant AND l.membership_id = p_membership),
  gaps AS (SELECT d.day, d.day - lag(d.day) OVER (ORDER BY d.day) AS gap FROM days d),
  recent AS (
    SELECT g.day, g.gap,
           count(*) FILTER (WHERE g.gap = 2) OVER (ORDER BY g.day RANGE BETWEEN interval '7 days' PRECEDING AND interval '1 day' PRECEDING) AS before
      FROM gaps g),
  runs AS (
    SELECT r.day, r.gap, r.before,
           sum(CASE WHEN r.gap = 1 OR (r.gap = 2 AND r.before = 0) THEN 0 ELSE 1 END) OVER (ORDER BY r.day) AS run
      FROM recent r),
  lengths AS (SELECT run, count(*)::integer AS n, max(day) AS last FROM runs GROUP BY run),
  streak AS (
    SELECT (SELECT max(n) FROM lengths) AS longest,
           (SELECT n FROM lengths ORDER BY last DESC LIMIT 1) AS current,
           (SELECT max(day) FROM days) AS last_day,
           (SELECT max(day) FROM gaps WHERE gap = 2) AS bridge)
  INSERT INTO lms.learner_rewards (tenant_id, membership_id, total_xp, items_completed, assessments_passed, milestones, certificates,
                                   streak_run, longest_streak, last_active_day, last_bridge_day, updated_at)
  SELECT p_tenant, p_membership, t.xp, t.items, t.passed, t.milestones, t.certificates, s.current, s.longest, s.last_day, s.bridge, p_now
    FROM totals t, streak s WHERE t.n > 0
  ON CONFLICT (tenant_id, membership_id) DO UPDATE SET
    total_xp = EXCLUDED.total_xp, items_completed = EXCLUDED.items_completed, assessments_passed = EXCLUDED.assessments_passed,
    milestones = EXCLUDED.milestones, certificates = EXCLUDED.certificates, streak_run = EXCLUDED.streak_run,
    longest_streak = EXCLUDED.longest_streak, last_active_day = EXCLUDED.last_active_day,
    last_bridge_day = EXCLUDED.last_bridge_day, updated_at = EXCLUDED.updated_at;

  -- a badge once reached stays
  INSERT INTO lms.learner_badges (tenant_id, membership_id, badge_id, awarded_at)
  SELECT p_tenant, p_membership, b.id, p_now
    FROM lms.learner_rewards r
    JOIN lms.badges b ON b.tenant_id = r.tenant_id AND b.status = 'active'
     AND b.threshold <= CASE b.metric
           WHEN 'total_xp' THEN r.total_xp WHEN 'items_completed' THEN r.items_completed
           WHEN 'assessments_passed' THEN r.assessments_passed WHEN 'milestones' THEN r.milestones
           WHEN 'certificates' THEN r.certificates ELSE r.longest_streak END
   WHERE r.tenant_id = p_tenant AND r.membership_id = p_membership
  ON CONFLICT (tenant_id, membership_id, badge_id) DO NOTHING;
END
$$;
REVOKE ALL ON FUNCTION lms.reward_recompute(uuid, uuid, timestamptz) FROM PUBLIC;

-- is the run of a learner still alive on `p_today`? (today and yesterday: yes; one missed day: only while forgiveness is available)
CREATE FUNCTION lms.streak_current(p_run integer, p_last date, p_bridge date, p_today date)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = lms, pg_temp
AS $$
  SELECT CASE WHEN p_last IS NULL THEN 0
              WHEN p_today - p_last <= 1 THEN p_run
              WHEN p_today - p_last = 2 AND (p_bridge IS NULL OR p_bridge < p_today - 7) THEN p_run
              ELSE 0 END
$$;
REVOKE ALL ON FUNCTION lms.streak_current(integer, date, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.streak_current(integer, date, date, date) TO lms_app;

-- ------------------------------------------------------------------ the award run: one bounded batch of learners of one college
CREATE FUNCTION lms.xp_award_run(p_tenant uuid, p_now timestamptz, p_max integer DEFAULT 200)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  m uuid;
  tz text := lms.tenant_tz(p_tenant);
  s jsonb := lms.reward_settings(p_tenant);
  v_pass numeric := (lms.atrisk_settings(p_tenant) ->> 'passMarkPercent')::numeric;
  v_cap integer;
  n integer;
  v_learners integer := 0;
  v_awards integer := 0;
BEGIN
  v_cap := (s ->> 'dailyCap')::integer;
  PERFORM lms.badge_defaults(p_tenant);
  FOR m IN SELECT d.membership_id FROM (SELECT DISTINCT e.membership_id FROM lms.xp_events e
                                         WHERE e.tenant_id = p_tenant AND e.not_before <= p_now) d
            ORDER BY d.membership_id LIMIT least(greatest(p_max, 1), 1000)
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('rewards:' || p_tenant::text || m::text, 0));
    IF NOT EXISTS (SELECT 1 FROM lms.tenant_memberships tm WHERE tm.tenant_id = p_tenant AND tm.id = m AND tm.status = 'active') THEN
      -- a removed member earns nothing; a suspended one keeps the events for later
      DELETE FROM lms.xp_events e USING lms.tenant_memberships tm
       WHERE e.tenant_id = p_tenant AND e.membership_id = m AND tm.tenant_id = e.tenant_id AND tm.id = m AND tm.status = 'removed';
      UPDATE lms.xp_events e SET not_before = p_now + interval '1 day' WHERE e.tenant_id = p_tenant AND e.membership_id = m;
      CONTINUE;
    END IF;
    WITH claimed AS MATERIALIZED (
      SELECT e.* FROM lms.xp_events e WHERE e.tenant_id = p_tenant AND e.membership_id = m AND e.not_before <= p_now
       ORDER BY e.occurred_at, e.source_type, e.source_id LIMIT 500 FOR UPDATE),
    judged AS MATERIALIZED (
      SELECT c.*, CASE WHEN c.source_type <> 'assessment' THEN 'award'
                       ELSE lms.xp_assessment_verdict(p_tenant, m, c.source_id, v_pass, p_now) END AS verdict
        FROM claimed c),
    fresh AS (
      SELECT j.*, lms.local_day(j.occurred_at, tz) AS day,
             (s ->> (j.source_type || 'Points'))::integer AS asked, j.source_type IN ('item', 'assessment') AS capped
        FROM judged j
       WHERE j.verdict = 'award'
         AND NOT EXISTS (SELECT 1 FROM lms.xp_ledger l WHERE l.tenant_id = p_tenant AND l.membership_id = m
                            AND l.source_type = j.source_type AND l.source_id = j.source_id)),
    priced AS (
      SELECT f.*, CASE WHEN NOT f.capped THEN f.asked ELSE
               least(f.asked, greatest(0, v_cap
                 - coalesce((SELECT sum(l.points) FROM lms.xp_ledger l
                              WHERE l.tenant_id = p_tenant AND l.membership_id = m AND l.local_day = f.day
                                AND l.source_type IN ('item', 'assessment')), 0)
                 - coalesce(sum(f.asked) FILTER (WHERE f.capped) OVER (PARTITION BY f.day ORDER BY f.occurred_at, f.source_type, f.source_id
                                                                       ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)))::integer
             END AS points
        FROM fresh f),
    written AS (
      INSERT INTO lms.xp_ledger (tenant_id, id, membership_id, source_type, source_id, offering_id, program_id, points, occurred_at,
                                 local_day, awarded_at)
      SELECT p_tenant, lms.uuid_v7(), m, p.source_type, p.source_id, p.offering_id, p.program_id, p.points, p.occurred_at, p.day, p_now
        FROM priced p
      ON CONFLICT (tenant_id, membership_id, source_type, source_id) DO NOTHING
      RETURNING 1),
    waiting AS (
      UPDATE lms.xp_events e SET not_before = p_now + interval '15 minutes'
        FROM judged j
       WHERE j.verdict = 'wait' AND e.tenant_id = p_tenant AND e.membership_id = m
         AND e.source_type = j.source_type AND e.source_id = j.source_id),
    done AS (
      DELETE FROM lms.xp_events e USING judged j
       WHERE j.verdict <> 'wait' AND e.tenant_id = p_tenant AND e.membership_id = m
         AND e.source_type = j.source_type AND e.source_id = j.source_id)
    SELECT count(*)::integer INTO n FROM written;
    IF n > 0 THEN PERFORM lms.reward_recompute(p_tenant, m, p_now); END IF;
    v_learners := v_learners + 1;
    v_awards := v_awards + n;
  END LOOP;
  RETURN jsonb_build_object('learners', v_learners, 'awards', v_awards,
           'due', (SELECT count(*) FROM lms.xp_events e WHERE e.tenant_id = p_tenant AND e.not_before <= p_now));
END
$$;
REVOKE ALL ON FUNCTION lms.xp_award_run(uuid, timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.xp_award_run(uuid, timestamptz, integer) TO lms_app;

CREATE FUNCTION lms.xp_award_tenants(p_now timestamptz)
RETURNS TABLE (tenant_id uuid)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = lms, pg_temp
AS $$
  SELECT t.id FROM lms.tenants t
   WHERE t.status = 'active' AND EXISTS (SELECT 1 FROM lms.xp_events e WHERE e.tenant_id = t.id AND e.not_before <= p_now)
   ORDER BY t.id
$$;
REVOKE ALL ON FUNCTION lms.xp_award_tenants(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.xp_award_tenants(timestamptz) TO lms_app;

-- every derived number of a college, again from the ledger (owner command `pnpm rewards:rebuild`)
CREATE FUNCTION lms.reward_rebuild(p_tenant uuid, p_now timestamptz)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  m uuid;
  n integer := 0;
BEGIN
  FOR m IN SELECT x.membership_id FROM (
             SELECT l.membership_id FROM lms.xp_ledger l WHERE l.tenant_id = p_tenant
             UNION SELECT r.membership_id FROM lms.learner_rewards r WHERE r.tenant_id = p_tenant) x
            ORDER BY x.membership_id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('rewards:' || p_tenant::text || m::text, 0));
    DELETE FROM lms.learner_rewards r WHERE r.tenant_id = p_tenant AND r.membership_id = m
       AND NOT EXISTS (SELECT 1 FROM lms.xp_ledger l WHERE l.tenant_id = p_tenant AND l.membership_id = m);
    PERFORM lms.reward_recompute(p_tenant, m, p_now);
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION lms.reward_rebuild(uuid, timestamptz) FROM PUBLIC;
