-- Step 15, part A.2 (ADR 0028): the skill score rollup.
-- A learner's score in a skill, in a program, is stored as TWO exact numbers (num = sum(weight x earned), den = sum(weight x possible)).
-- Nothing is divided on write; a threshold test is a cross-multiplication; a displayed percentage is rounded once (lms.round_frac).
-- Reads never recompute: triggers write change MARKS in the transaction of the change, a scheduled job recomputes the marked learners.

CREATE TABLE lms.skill_dirty (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  membership_id uuid NOT NULL,
  marked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, membership_id)
);

CREATE TABLE lms.learner_skill_scores (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  num numeric NOT NULL CHECK (num >= 0),
  den numeric NOT NULL CHECK (den >= 0),
  evidence integer NOT NULL CHECK (evidence >= 0),
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, program_id, membership_id, skill_id),
  CONSTRAINT learner_skill_scores_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT learner_skill_scores_skill_fk FOREIGN KEY (tenant_id, skill_id)
    REFERENCES lms.skills (tenant_id, id) ON DELETE RESTRICT,
  -- academic history: never cascades from a membership
  CONSTRAINT learner_skill_scores_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX learner_skill_scores_member_idx ON lms.learner_skill_scores (tenant_id, membership_id, program_id);

-- when the rollup last ran for a college (the "data as of" of the skill reports)
CREATE TABLE lms.skill_rollup_state (
  tenant_id uuid PRIMARY KEY REFERENCES lms.tenants (id),
  last_run_at timestamptz NOT NULL,
  last_full_day date
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['skill_dirty', 'learner_skill_scores', 'skill_rollup_state']
  LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))',
      t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
-- the application reads the scores and the state; marks and writes belong to the triggers and the definer function
GRANT SELECT ON lms.learner_skill_scores, lms.skill_rollup_state TO lms_app;

-- ------------------------------------------------------------------ the evidence
-- For the given members (NULL = every active learner of the program's batches): per skill, num / den / number of items of evidence.
-- ONLY RELEASED results count (what the learner may see: blind grading and unreleased marks never leak into a skill score):
--   * quizzes: the graded attempt of an assessment with the highest percentage (ties: the later attempt), visible by the assessment's
--     own rule at p_now; each question that is not dropped counts, with the tags of the QUESTION or, when it has none, those of the item;
--   * rubric criteria: the points of the level chosen in the current RELEASED grade (before any late penalty: lateness is not competence),
--     the maximum being the best level of that criterion in the pinned rubric version.
-- Weights are integers and points are numeric, so every sum is exact.
CREATE FUNCTION lms.skill_evidence(p_tenant uuid, p_program uuid, p_memberships uuid[], p_now timestamptz)
RETURNS TABLE (membership_id uuid, skill_id uuid, num numeric, den numeric, evidence integer)
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  WITH offs AS MATERIALIZED (
    SELECT so.offering_id FROM lms.stage_offerings so WHERE so.tenant_id = p_tenant AND so.program_id = p_program),
  members AS MATERIALIZED (
    SELECT bl.membership_id FROM lms.batch_learners bl
     WHERE bl.tenant_id = p_tenant AND bl.program_id = p_program AND bl.status = 'active'
       AND (p_memberships IS NULL OR bl.membership_id = ANY (p_memberships))
    GROUP BY bl.membership_id),
  parts AS MATERIALIZED (
    SELECT cp.id AS participant_id, cp.membership_id, cp.offering_id
      FROM lms.course_participants cp
      JOIN members m ON m.membership_id = cp.membership_id
     WHERE cp.tenant_id = p_tenant AND cp.participation = 'learner'
       AND cp.offering_id IN (SELECT offering_id FROM offs)),
  best AS MATERIALIZED (
    SELECT DISTINCT ON (a.assessment_item_id, a.participant_id)
           a.id AS attempt_id, a.participant_id, a.assessment_item_id, pt.membership_id
      FROM lms.attempts a
      JOIN parts pt ON pt.participant_id = a.participant_id
      JOIN lms.assessments s ON s.tenant_id = a.tenant_id AND s.item_id = a.assessment_item_id
      LEFT JOIN lms.assessment_accommodations acc ON acc.tenant_id = a.tenant_id
           AND acc.assessment_item_id = a.assessment_item_id AND acc.participant_id = a.participant_id
     WHERE a.tenant_id = p_tenant AND a.status = 'graded' AND a.max_score > 0
       AND CASE s.results_visibility
             WHEN 'immediate' THEN true
             WHEN 'after_close' THEN s.closes_at IS NOT NULL AND p_now >= greatest(s.closes_at, coalesce(acc.extended_close_at, s.closes_at))
             ELSE a.released_at IS NOT NULL END
     ORDER BY a.assessment_item_id, a.participant_id, a.score * 100 / a.max_score DESC, a.attempt_no DESC),
  q_ev AS (
    SELECT b.membership_id, g.skill_id, g.weight::numeric * coalesce(aq.score, 0) AS n, g.weight::numeric * aq.points AS d
      FROM best b
      JOIN lms.attempt_questions aq ON aq.tenant_id = p_tenant AND aq.attempt_id = b.attempt_id AND NOT aq.dropped
      CROSS JOIN LATERAL (
        SELECT t.skill_id, t.weight FROM lms.skill_tags t
         WHERE t.tenant_id = p_tenant AND t.target_kind = 'question' AND t.target_id = aq.question_id
        UNION ALL
        SELECT t.skill_id, t.weight FROM lms.skill_tags t
         WHERE t.tenant_id = p_tenant AND t.target_kind = 'assessment_item' AND t.target_id = aq.assessment_item_id
           AND NOT EXISTS (SELECT 1 FROM lms.skill_tags q2
                            WHERE q2.tenant_id = p_tenant AND q2.target_kind = 'question' AND q2.target_id = aq.question_id)) g),
  r_ev AS (
    SELECT pt.membership_id, t.skill_id, t.weight::numeric * (gr.rubric_selection -> (c ->> 'id') ->> 'points')::numeric AS n,
           t.weight::numeric * (SELECT max((l ->> 'points')::numeric) FROM jsonb_array_elements(c -> 'levels') l) AS d
      FROM lms.assignment_grades gr
      JOIN parts pt ON pt.participant_id = gr.participant_id
      JOIN lms.rubric_versions rv ON rv.tenant_id = gr.tenant_id AND rv.id = gr.rubric_version_id
      CROSS JOIN LATERAL jsonb_array_elements(rv.criteria) c
      JOIN lms.skill_tags t ON t.tenant_id = gr.tenant_id AND t.target_kind = 'rubric_criterion'
           AND t.target_id = rv.rubric_id AND t.criterion_key = c ->> 'id'
     WHERE gr.tenant_id = p_tenant AND gr.released_at IS NOT NULL AND gr.rubric_selection IS NOT NULL
       AND gr.rubric_selection ? (c ->> 'id')),
  allev AS (SELECT * FROM q_ev UNION ALL SELECT * FROM r_ev)
  SELECT e.membership_id, e.skill_id, sum(e.n), sum(e.d), count(*)::integer FROM allev e GROUP BY e.membership_id, e.skill_id
$$;
REVOKE ALL ON FUNCTION lms.skill_evidence(uuid, uuid, uuid[], timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.skill_evidence(uuid, uuid, uuid[], timestamptz) TO lms_app;

-- ------------------------------------------------------------------ change marks (written in the transaction of the change)
CREATE FUNCTION lms.skill_mark_participant()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  -- only learners of an offering that belongs to a training program matter
  INSERT INTO lms.skill_dirty (tenant_id, membership_id)
  SELECT cp.tenant_id, cp.membership_id FROM lms.course_participants cp
   WHERE cp.tenant_id = NEW.tenant_id AND cp.id = NEW.participant_id
     AND EXISTS (SELECT 1 FROM lms.stage_offerings so WHERE so.tenant_id = cp.tenant_id AND so.offering_id = cp.offering_id)
  ON CONFLICT (tenant_id, membership_id) DO UPDATE SET marked_at = clock_timestamp();
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.skill_mark_participant() FROM PUBLIC;

-- a quiz is graded / regraded / released (status, score, release) and an assignment grade is written or released
CREATE TRIGGER skill_mark_attempts AFTER UPDATE OF status, score, max_score, released_at ON lms.attempts
  FOR EACH ROW WHEN (NEW.status = 'graded') EXECUTE FUNCTION lms.skill_mark_participant();
CREATE TRIGGER skill_mark_grades AFTER INSERT OR UPDATE ON lms.assignment_grades
  FOR EACH ROW EXECUTE FUNCTION lms.skill_mark_participant();

-- an administrator's change of tags, program skills or offerings marks every active learner of the affected program(s):
-- rare, bounded by the batch sizes, and the only correct answer (the evidence of everybody changes)
CREATE FUNCTION lms.skill_mark_all_learners()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE t uuid; prog uuid;
BEGIN
  -- a statement trigger has no NEW / OLD: the writer's own college is the transaction's tenant
  IF TG_LEVEL = 'STATEMENT' THEN t := lms.current_tenant_id();
  ELSE t := CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END; END IF;
  IF TG_TABLE_NAME IN ('program_skills', 'stage_offerings') THEN
    prog := CASE WHEN TG_OP = 'DELETE' THEN OLD.program_id ELSE NEW.program_id END;
  END IF;
  INSERT INTO lms.skill_dirty (tenant_id, membership_id)
  SELECT DISTINCT bl.tenant_id, bl.membership_id FROM lms.batch_learners bl
   WHERE bl.tenant_id = t AND bl.status = 'active' AND (prog IS NULL OR bl.program_id = prog)
  ON CONFLICT (tenant_id, membership_id) DO UPDATE SET marked_at = clock_timestamp();
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.skill_mark_all_learners() FROM PUBLIC;
CREATE TRIGGER skill_mark_tags AFTER INSERT OR UPDATE OR DELETE ON lms.skill_tags
  FOR EACH STATEMENT EXECUTE FUNCTION lms.skill_mark_all_learners();
CREATE TRIGGER skill_mark_program_skills AFTER INSERT OR UPDATE OR DELETE ON lms.program_skills
  FOR EACH ROW EXECUTE FUNCTION lms.skill_mark_all_learners();
CREATE TRIGGER skill_mark_stage_offerings AFTER INSERT OR DELETE ON lms.stage_offerings
  FOR EACH ROW EXECUTE FUNCTION lms.skill_mark_all_learners();

-- a learner joining (or returning to) a batch may already have evidence
CREATE FUNCTION lms.skill_mark_enrolled()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  INSERT INTO lms.skill_dirty (tenant_id, membership_id) VALUES (NEW.tenant_id, NEW.membership_id)
  ON CONFLICT (tenant_id, membership_id) DO UPDATE SET marked_at = clock_timestamp();
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.skill_mark_enrolled() FROM PUBLIC;
CREATE TRIGGER skill_mark_batch_learners AFTER INSERT OR UPDATE OF status ON lms.batch_learners
  FOR EACH ROW EXECUTE FUNCTION lms.skill_mark_enrolled();

-- ------------------------------------------------------------------ the run
-- One bounded batch for one college: recompute the marked learners for every program they are active in, replace their rows, delete
-- only the marks it took (a mark made meanwhile survives). Once per local day it also marks every active batch learner: the clock
-- makes results visible ("after the close date") without a write, and this keeps a missed mark from lasting more than a day.
-- Returns how many marks are left.
CREATE FUNCTION lms.skill_rollup_run(p_tenant uuid, p_now timestamptz DEFAULT now(), p_max integer DEFAULT 200)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  claimed uuid[];
  prog uuid;
  tz text := lms.tenant_tz(p_tenant);
  today date := lms.local_day(p_now, tz);
  last_day date;
  left_n integer;
BEGIN
  SELECT s.last_full_day INTO last_day FROM lms.skill_rollup_state s WHERE s.tenant_id = p_tenant;
  IF last_day IS DISTINCT FROM today THEN
    INSERT INTO lms.skill_dirty (tenant_id, membership_id)
    SELECT DISTINCT bl.tenant_id, bl.membership_id FROM lms.batch_learners bl
     WHERE bl.tenant_id = p_tenant AND bl.status = 'active'
    ON CONFLICT (tenant_id, membership_id) DO NOTHING;
    INSERT INTO lms.skill_rollup_state (tenant_id, last_run_at, last_full_day) VALUES (p_tenant, p_now, today)
    ON CONFLICT (tenant_id) DO UPDATE SET last_full_day = today;
  END IF;

  SELECT coalesce(array_agg(x.membership_id), '{}') INTO claimed FROM (
    SELECT d.membership_id FROM lms.skill_dirty d WHERE d.tenant_id = p_tenant
     ORDER BY d.marked_at, d.membership_id LIMIT p_max FOR UPDATE SKIP LOCKED) x;

  IF cardinality(claimed) > 0 THEN
    FOR prog IN SELECT DISTINCT bl.program_id FROM lms.batch_learners bl
                 WHERE bl.tenant_id = p_tenant AND bl.status = 'active' AND bl.membership_id = ANY (claimed)
    LOOP
      DELETE FROM lms.learner_skill_scores s
       WHERE s.tenant_id = p_tenant AND s.program_id = prog AND s.membership_id = ANY (claimed);
      INSERT INTO lms.learner_skill_scores (tenant_id, program_id, membership_id, skill_id, num, den, evidence, computed_at)
      SELECT p_tenant, prog, e.membership_id, e.skill_id, e.num, e.den, e.evidence, p_now
        FROM lms.skill_evidence(p_tenant, prog, claimed, p_now) e;
    END LOOP;
    DELETE FROM lms.skill_dirty d WHERE d.tenant_id = p_tenant AND d.membership_id = ANY (claimed);
  END IF;

  INSERT INTO lms.skill_rollup_state (tenant_id, last_run_at) VALUES (p_tenant, p_now)
  ON CONFLICT (tenant_id) DO UPDATE SET last_run_at = p_now;
  SELECT count(*)::integer INTO left_n FROM lms.skill_dirty WHERE tenant_id = p_tenant;
  RETURN left_n;
END
$$;
REVOKE ALL ON FUNCTION lms.skill_rollup_run(uuid, timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.skill_rollup_run(uuid, timestamptz, integer) TO lms_app;

-- colleges that have marks to apply (and active batch learners for the daily pass)
CREATE FUNCTION lms.skill_rollup_tenants()
RETURNS TABLE (tenant_id uuid)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = lms, pg_temp
AS $$ SELECT DISTINCT t.id FROM lms.tenants t
       WHERE t.status = 'active' AND (EXISTS (SELECT 1 FROM lms.skill_dirty d WHERE d.tenant_id = t.id)
                                      OR EXISTS (SELECT 1 FROM lms.batch_learners b WHERE b.tenant_id = t.id AND b.status = 'active'))
       ORDER BY t.id $$;
REVOKE ALL ON FUNCTION lms.skill_rollup_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.skill_rollup_tenants() TO lms_app;
