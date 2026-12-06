-- Step 15, part A.3 (ADR 0028): the program completion evaluator and its append-only snapshots.
-- lms.program_evaluate(tenant, program, membership, p_now) is deterministic: the same data and the same instant give the same answer. Every
-- comparison is exact (cross-multiplication: 17 of 20 = 85 % passes a rule of 85, 16 of 20 does not). The snapshot holds a reason per rule.
-- A re-run that changes nothing writes nothing (the latest snapshot with the same content is returned).

CREATE TABLE lms.program_evaluations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  evaluated_at timestamptz NOT NULL,
  eligible boolean NOT NULL,
  level text,
  overall_num numeric CHECK (overall_num >= 0),
  overall_den numeric CHECK (overall_den > 0),
  -- [{ rule, passed, required, actual, reason }]
  rules jsonb NOT NULL CHECK (jsonb_typeof(rules) = 'array'),
  content_hash text NOT NULL,
  CONSTRAINT program_evaluations_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT program_evaluations_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT program_evaluations_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX program_evaluations_latest_idx ON lms.program_evaluations (tenant_id, program_id, membership_id, evaluated_at DESC, id DESC);

ALTER TABLE lms.program_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.program_evaluations FORCE ROW LEVEL SECURITY;
CREATE POLICY program_evaluations_all ON lms.program_evaluations FOR ALL TO lms_app
  USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    EXECUTE format('CREATE POLICY owner_all ON lms.program_evaluations FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
  END IF;
END
$$;
-- written only by program_evaluate (definer)
GRANT SELECT ON lms.program_evaluations TO lms_app;

-- append-only for everyone (the dev cleanup switches the trigger off and on again, like the gradebook's)
CREATE FUNCTION lms.program_evaluations_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = lms, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'program evaluations are append-only' USING ERRCODE = 'check_violation', CONSTRAINT = 'program_evaluations_immutable';
END
$$;
REVOKE ALL ON FUNCTION lms.program_evaluations_immutable() FROM PUBLIC;
CREATE TRIGGER program_evaluations_immutable BEFORE UPDATE OR DELETE ON lms.program_evaluations
  FOR EACH ROW EXECUTE FUNCTION lms.program_evaluations_immutable();

-- ------------------------------------------------------------------ the percentage of a learner's best graded attempt of an item
-- returns (score, max) of the attempt with the highest percentage (ties: the later attempt); NULL row when none.
CREATE FUNCTION lms.best_attempt(p_tenant uuid, p_membership uuid, p_item uuid)
RETURNS TABLE (score numeric, max_score numeric)
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  SELECT a.score, a.max_score
    FROM lms.attempts a
    JOIN lms.course_participants cp ON cp.tenant_id = a.tenant_id AND cp.id = a.participant_id
   WHERE a.tenant_id = p_tenant AND a.assessment_item_id = p_item AND cp.membership_id = p_membership
     AND a.status = 'graded' AND a.max_score > 0
   ORDER BY a.score / a.max_score DESC, a.attempt_no DESC
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION lms.best_attempt(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.best_attempt(uuid, uuid, uuid) TO lms_app;

-- ------------------------------------------------------------------ the evaluator
CREATE FUNCTION lms.program_evaluate(p_tenant uuid, p_program uuid, p_membership uuid, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  prog lms.training_programs;
  rules jsonb := '[]'::jsonb;
  r jsonb;
  min_learning numeric;
  total integer;
  done integer;
  item uuid;
  ba record;
  pass_score numeric;
  min_final numeric;
  lowest numeric;
  unchanged boolean := false;
  ok boolean;
  all_ok boolean := true;
  o_num numeric;
  o_den numeric;
  lvl text;
  th record;
  sk record;
  hash text;
  prev record;
  new_id uuid;
  n_rules integer := 0;
BEGIN
  SELECT * INTO prog FROM lms.training_programs WHERE tenant_id = p_tenant AND id = p_program;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'program_not_found'); END IF;
  IF NOT EXISTS (SELECT 1 FROM lms.batch_learners bl WHERE bl.tenant_id = p_tenant AND bl.program_id = p_program
                  AND bl.membership_id = p_membership AND bl.status = 'active') THEN
    RETURN jsonb_build_object('result', 'not_enrolled');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM lms.tenant_memberships m WHERE m.tenant_id = p_tenant AND m.id = p_membership
                  AND m.status IN ('active', 'pending')) THEN
    RETURN jsonb_build_object('result', 'not_active');
  END IF;

  -- 1. learning completion: required, visible items of the program's offerings that the learner completed
  min_learning := (prog.completion_rules ->> 'minLearningPercent')::numeric;
  IF min_learning IS NOT NULL THEN
    n_rules := n_rules + 1;
    SELECT count(*)::integer, count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM lms.item_progress ip JOIN lms.course_participants cp ON cp.tenant_id = ip.tenant_id AND cp.id = ip.participant_id
              WHERE ip.tenant_id = p_tenant AND ip.item_id = i.id AND ip.status = 'completed' AND cp.membership_id = p_membership))::integer
      INTO total, done
      FROM lms.content_items i
      JOIN lms.content_modules m ON m.tenant_id = i.tenant_id AND m.id = i.module_id
     WHERE i.tenant_id = p_tenant AND i.deleted_at IS NULL AND i.published AND i.required AND m.deleted_at IS NULL AND m.published
       AND i.offering_id IN (SELECT so.offering_id FROM lms.stage_offerings so WHERE so.tenant_id = p_tenant AND so.program_id = p_program);
    ok := total > 0 AND done * 100 >= min_learning * total;
    rules := rules || jsonb_build_array(jsonb_build_object('rule', 'learning_completion', 'passed', ok,
      'required', min_learning, 'actual', jsonb_build_object('completed', done, 'total', total),
      'reason', CASE WHEN total = 0 THEN 'the program has no required items' WHEN ok THEN 'met'
                     ELSE format('%s of %s required items completed', done, total) END));
    all_ok := all_ok AND ok;
  END IF;

  -- 2. mandatory assessments passed (the assessment's own passing score, on the best graded attempt)
  FOR item IN SELECT value::uuid FROM jsonb_array_elements_text(coalesce(prog.completion_rules -> 'mandatoryItemIds', '[]'::jsonb)) LOOP
    n_rules := n_rules + 1;
    SELECT * INTO ba FROM lms.best_attempt(p_tenant, p_membership, item);
    SELECT s.passing_score INTO o_num FROM lms.assessments s WHERE s.tenant_id = p_tenant AND s.item_id = item;
    ok := ba.score IS NOT NULL AND o_num IS NOT NULL AND ba.score * 100 >= o_num * ba.max_score;
    rules := rules || jsonb_build_array(jsonb_build_object('rule', 'mandatory_assessment', 'itemId', item, 'passed', ok,
      'required', o_num,
      'actual', CASE WHEN ba.score IS NULL THEN NULL ELSE jsonb_build_object('score', ba.score, 'max', ba.max_score) END,
      'reason', CASE WHEN o_num IS NULL THEN 'the assessment has no passing score' WHEN ba.score IS NULL THEN 'not attempted'
                     WHEN ok THEN 'passed' ELSE 'below the passing score' END));
    all_ok := all_ok AND ok;
  END LOOP;

  -- 3. practical tasks submitted
  FOR item IN SELECT value::uuid FROM jsonb_array_elements_text(coalesce(prog.completion_rules -> 'practicalItemIds', '[]'::jsonb)) LOOP
    n_rules := n_rules + 1;
    ok := EXISTS (SELECT 1 FROM lms.submissions sb JOIN lms.course_participants cp ON cp.tenant_id = sb.tenant_id AND cp.id = sb.participant_id
                   WHERE sb.tenant_id = p_tenant AND sb.assignment_item_id = item AND cp.membership_id = p_membership);
    rules := rules || jsonb_build_array(jsonb_build_object('rule', 'practical_submitted', 'itemId', item, 'passed', ok,
      'required', true, 'actual', ok, 'reason', CASE WHEN ok THEN 'submitted' ELSE 'not submitted' END));
    all_ok := all_ok AND ok;
  END LOOP;

  -- 4. minimum proficiency per skill (live evidence of this one learner, released results only)
  FOR sk IN SELECT ps.skill_id, k.key, ps.min_percent FROM lms.program_skills ps
              JOIN lms.skills k ON k.tenant_id = ps.tenant_id AND k.id = ps.skill_id
             WHERE ps.tenant_id = p_tenant AND ps.program_id = p_program AND ps.min_percent IS NOT NULL
             ORDER BY k.key LOOP
    n_rules := n_rules + 1;
    SELECT e.num, e.den INTO o_num, o_den FROM lms.skill_evidence(p_tenant, p_program, ARRAY[p_membership], p_now) e WHERE e.skill_id = sk.skill_id;
    ok := o_den IS NOT NULL AND o_den > 0 AND o_num * 100 >= sk.min_percent * o_den;
    rules := rules || jsonb_build_array(jsonb_build_object('rule', 'skill_proficiency', 'skill', sk.key, 'passed', ok,
      'required', sk.min_percent,
      'actual', CASE WHEN o_den IS NULL THEN NULL ELSE jsonb_build_object('percent', lms.round_frac(o_num * 100, o_den, 'half_up', 2)) END,
      'reason', CASE WHEN o_den IS NULL OR o_den = 0 THEN 'no evidence yet' WHEN ok THEN 'met' ELSE 'below the minimum' END));
    all_ok := all_ok AND ok;
  END LOOP;

  -- 5. the final assessment: passed, and the minimum final percentage
  o_num := NULL; o_den := NULL;
  IF prog.final_item_id IS NOT NULL THEN
    SELECT * INTO ba FROM lms.best_attempt(p_tenant, p_membership, prog.final_item_id);
    IF ba.score IS NOT NULL THEN o_num := ba.score; o_den := ba.max_score; END IF;
    IF coalesce((prog.completion_rules ->> 'finalPassed')::boolean, false) THEN
      n_rules := n_rules + 1;
      SELECT s.passing_score INTO pass_score FROM lms.assessments s WHERE s.tenant_id = p_tenant AND s.item_id = prog.final_item_id;
      ok := o_num IS NOT NULL AND pass_score IS NOT NULL AND o_num * 100 >= pass_score * o_den;
      rules := rules || jsonb_build_array(jsonb_build_object('rule', 'final_passed', 'passed', ok, 'required', pass_score,
        'actual', CASE WHEN o_num IS NULL THEN NULL ELSE jsonb_build_object('score', o_num, 'max', o_den) END,
        'reason', CASE WHEN pass_score IS NULL THEN 'the final assessment has no passing score' WHEN o_num IS NULL THEN 'not attempted'
                       WHEN ok THEN 'passed' ELSE 'below the passing score' END));
      all_ok := all_ok AND ok;
    END IF;
    IF (prog.completion_rules ->> 'minFinalPercent') IS NOT NULL THEN
      n_rules := n_rules + 1;
      min_final := (prog.completion_rules ->> 'minFinalPercent')::numeric;
      ok := o_num IS NOT NULL AND o_num * 100 >= min_final * o_den;
      rules := rules || jsonb_build_array(jsonb_build_object('rule', 'minimum_final_score', 'passed', ok, 'required', min_final,
        'actual', CASE WHEN o_num IS NULL THEN NULL ELSE jsonb_build_object('percent', lms.round_frac(o_num * 100, o_den, 'half_up', 2)) END,
        'reason', CASE WHEN o_num IS NULL THEN 'not attempted' WHEN ok THEN 'met' ELSE 'below the minimum' END));
      all_ok := all_ok AND ok;
    END IF;
  END IF;

  IF n_rules = 0 THEN
    rules := rules || jsonb_build_array(jsonb_build_object('rule', 'rules_configured', 'passed', false, 'required', true,
      'actual', false, 'reason', 'no completion rules are set for this program'));
    all_ok := false;
  END IF;

  -- the level: the final percentage; with no final assessment, all skill evidence of the program together. Exact: n x 100 >= min x d.
  IF o_den IS NULL THEN
    SELECT sum(e.num), sum(e.den) INTO o_num, o_den FROM lms.skill_evidence(p_tenant, p_program, ARRAY[p_membership], p_now) e;
    IF o_den IS NOT NULL AND o_den = 0 THEN o_num := NULL; o_den := NULL; END IF;
  END IF;
  IF o_den IS NOT NULL THEN
    FOR th IN SELECT x ->> 'name' AS name, (x ->> 'minPercent')::numeric AS min_percent
                FROM jsonb_array_elements(prog.level_thresholds) x ORDER BY (x ->> 'minPercent')::numeric LOOP
      IF o_num * 100 >= th.min_percent * o_den THEN lvl := th.name; END IF;
    END LOOP;
  END IF;
  SELECT min((x ->> 'minPercent')::numeric) INTO lowest FROM jsonb_array_elements(prog.level_thresholds) x;
  ok := lvl IS NOT NULL;
  rules := rules || jsonb_build_array(jsonb_build_object('rule', 'level', 'passed', ok, 'required', lowest,
    'actual', CASE WHEN o_den IS NULL THEN NULL ELSE jsonb_build_object('percent', lms.round_frac(o_num * 100, o_den, 'half_up', 2)) END,
    'reason', CASE WHEN o_den IS NULL THEN 'no score yet' WHEN ok THEN lvl ELSE 'below the lowest level' END));
  all_ok := all_ok AND ok;

  -- the snapshot: a re-run that changes nothing writes nothing
  hash := md5(rules::text || all_ok::text || coalesce(lvl, '') || coalesce(o_num::text, '') || '/' || coalesce(o_den::text, ''));
  SELECT * INTO prev FROM lms.program_evaluations e
   WHERE e.tenant_id = p_tenant AND e.program_id = p_program AND e.membership_id = p_membership
   ORDER BY e.evaluated_at DESC, e.id DESC LIMIT 1;
  IF FOUND AND prev.content_hash = hash THEN
    new_id := prev.id;
    unchanged := true;
  ELSE
    new_id := lms.uuid_v7();
    INSERT INTO lms.program_evaluations (id, tenant_id, program_id, membership_id, evaluated_at, eligible, level, overall_num, overall_den, rules, content_hash)
    VALUES (new_id, p_tenant, p_program, p_membership, p_now, all_ok, lvl, o_num, o_den, rules, hash);
  END IF;
  RETURN jsonb_build_object('result', 'ok', 'evaluationId', new_id, 'unchanged', unchanged, 'eligible', all_ok, 'level', lvl,
    'overall', CASE WHEN o_den IS NULL THEN NULL ELSE jsonb_build_object('num', o_num, 'den', o_den,
                 'percent', lms.round_frac(o_num * 100, o_den, 'half_up', 2)) END,
    'rules', rules, 'evaluatedAt', CASE WHEN unchanged THEN prev.evaluated_at ELSE p_now END);
END
$$;
REVOKE ALL ON FUNCTION lms.program_evaluate(uuid, uuid, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.program_evaluate(uuid, uuid, uuid, timestamptz) TO lms_app;
