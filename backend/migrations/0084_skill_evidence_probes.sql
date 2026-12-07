-- Found by the 5,000-learner benchmark once it created answered questions (before that it computed no evidence at all): in a college without
-- statistics lms.skill_evidence took 3.1 s for a rollup batch of 500. The planner cannot tell a unique key from a shorter index when it has no
-- estimates, so it read every attempt of an assessment (and every participant of an offering) and filtered the learner out row by row.
-- Every row is now reached per participant through its unique key: the key's last column is asked for as a closed range with ORDER BY on it,
-- which only the unique key delivers without a sort. Measured (500 of 5,000 learners): fresh 3102 -> 226 ms, one learner 24.5 -> 4.5 ms;
-- analyzed 315 ms unchanged, one learner 12.2 -> 4.6 ms. Same rows. `enable_nestloop = off` was measured and rejected (one learner 3-4x slower).
-- Same signature, grants and settings.
CREATE OR REPLACE FUNCTION lms.skill_evidence(p_tenant uuid, p_program uuid, p_memberships uuid[], p_now timestamptz)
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
    -- course_participants_one_key (tenant, offering, membership)
    SELECT cp.id AS participant_id, m.membership_id, o.offering_id
      FROM members m
      CROSS JOIN offs o
      CROSS JOIN LATERAL (SELECT p.id FROM lms.course_participants p
                           WHERE p.tenant_id = p_tenant AND p.offering_id = o.offering_id AND p.membership_id >= m.membership_id AND p.membership_id <= m.membership_id
                             AND p.participation = 'learner'
                           ORDER BY p.membership_id OFFSET 0) cp),
  tests AS MATERIALIZED (
    SELECT s.item_id, s.offering_id, s.results_visibility, s.closes_at FROM offs o
     CROSS JOIN LATERAL (SELECT x.item_id, x.offering_id, x.results_visibility, x.closes_at FROM lms.assessments x
                          WHERE x.tenant_id = p_tenant AND x.offering_id = o.offering_id OFFSET 0) s),
  tasks AS MATERIALIZED (
    SELECT s.item_id, s.offering_id FROM offs o
     CROSS JOIN LATERAL (SELECT x.item_id, x.offering_id FROM lms.assignments x
                          WHERE x.tenant_id = p_tenant AND x.offering_id = o.offering_id OFFSET 0) s),
  best AS MATERIALIZED (
    -- the best visible graded attempt, by attempts_number_key (tenant, assessment, participant, attempt_no)
    SELECT b.attempt_id, pt.membership_id
      FROM parts pt
      JOIN tests s ON s.offering_id = pt.offering_id
      LEFT JOIN LATERAL (SELECT c.extended_close_at FROM lms.assessment_accommodations c
                          WHERE c.tenant_id = p_tenant AND c.assessment_item_id = s.item_id AND c.participant_id = pt.participant_id
                         OFFSET 0) acc ON true
      CROSS JOIN LATERAL (
        SELECT a.id AS attempt_id
          FROM (SELECT x.id, x.score, x.max_score, x.attempt_no, x.status, x.released_at FROM lms.attempts x
                 WHERE x.tenant_id = p_tenant AND x.assessment_item_id = s.item_id
                   AND x.participant_id >= pt.participant_id AND x.participant_id <= pt.participant_id
                 ORDER BY x.participant_id, x.attempt_no OFFSET 0) a
         WHERE a.status = 'graded' AND a.max_score > 0
           AND CASE s.results_visibility
                 WHEN 'immediate' THEN true
                 WHEN 'after_close' THEN s.closes_at IS NOT NULL AND p_now >= greatest(s.closes_at, coalesce(acc.extended_close_at, s.closes_at))
                 ELSE a.released_at IS NOT NULL END
         ORDER BY a.score * 100 / a.max_score DESC, a.attempt_no DESC
         LIMIT 1) b),
  q_ev AS (
    SELECT b.membership_id, g.skill_id, g.weight::numeric * coalesce(aq.score, 0) AS n, g.weight::numeric * aq.points AS d
      FROM best b
      -- attempt_questions primary key (tenant, attempt, position)
      CROSS JOIN LATERAL (SELECT x.question_id, x.assessment_item_id, x.score, x.points FROM lms.attempt_questions x
                           WHERE x.tenant_id = p_tenant AND x.attempt_id = b.attempt_id AND NOT x.dropped OFFSET 0) aq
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
      FROM parts pt
      JOIN tasks k ON k.offering_id = pt.offering_id
      -- assignment_grades primary key (tenant, assignment, participant)
      CROSS JOIN LATERAL (SELECT x.rubric_selection, x.rubric_version_id FROM lms.assignment_grades x
                           WHERE x.tenant_id = p_tenant AND x.assignment_item_id = k.item_id
                             AND x.participant_id >= pt.participant_id AND x.participant_id <= pt.participant_id
                             AND x.released_at IS NOT NULL AND x.rubric_selection IS NOT NULL
                           ORDER BY x.participant_id OFFSET 0) gr
      CROSS JOIN LATERAL (SELECT v.rubric_id, v.criteria FROM lms.rubric_versions v
                           WHERE v.tenant_id = p_tenant AND v.id = gr.rubric_version_id OFFSET 0) rv
      CROSS JOIN LATERAL jsonb_array_elements(rv.criteria) c
      JOIN lms.skill_tags t ON t.tenant_id = p_tenant AND t.target_kind = 'rubric_criterion'
           AND t.target_id = rv.rubric_id AND t.criterion_key = c ->> 'id'
     WHERE gr.rubric_selection ? (c ->> 'id')),
  allev AS (SELECT * FROM q_ev UNION ALL SELECT * FROM r_ev)
  SELECT e.membership_id, e.skill_id, sum(e.n), sum(e.d), count(*)::integer FROM allev e GROUP BY e.membership_id, e.skill_id
$$;

-- The same mistake in the evaluator: lms.best_attempt read EVERY attempt of an assessment and joined the participant to each (2.3 s a call
-- without statistics, four calls per evaluation: 9 s to evaluate one learner of 5,000), and the practical-task check had the same shape.
CREATE OR REPLACE FUNCTION lms.best_attempt(p_tenant uuid, p_membership uuid, p_item uuid)
RETURNS TABLE (score numeric, max_score numeric)
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  SELECT a.score, a.max_score
    FROM (SELECT t.offering_id FROM lms.assessments t
            WHERE t.tenant_id = p_tenant AND t.item_id >= p_item AND t.item_id <= p_item ORDER BY t.item_id OFFSET 0) s
    CROSS JOIN LATERAL (SELECT p.id FROM lms.course_participants p
                         WHERE p.tenant_id = p_tenant AND p.offering_id = s.offering_id
                           AND p.membership_id >= p_membership AND p.membership_id <= p_membership
                         ORDER BY p.membership_id OFFSET 0) cp
    CROSS JOIN LATERAL (SELECT x.score, x.max_score, x.attempt_no, x.status FROM lms.attempts x
                         WHERE x.tenant_id = p_tenant AND x.assessment_item_id = p_item
                           AND x.participant_id >= cp.id AND x.participant_id <= cp.id
                         ORDER BY x.participant_id, x.attempt_no OFFSET 0) a
   WHERE a.status = 'graded' AND a.max_score > 0
   ORDER BY a.score / a.max_score DESC, a.attempt_no DESC
   LIMIT 1
$$;

-- program_evaluate as in 0082; only the practical-task check changed.
CREATE OR REPLACE FUNCTION lms.program_evaluate(p_tenant uuid, p_program uuid, p_membership uuid, p_now timestamptz)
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
  evid jsonb;
BEGIN
  -- two evaluations of one learner in one program serialise: each sees the other's snapshot as 'latest' (dedupe by hash is exact)
  PERFORM pg_advisory_xact_lock(hashtextextended('program.evaluate:' || p_tenant::text || p_program::text || p_membership::text, 0));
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
    -- one probe per item by unique keys: the learner's participant row in the item's offering (tenant, offering, membership), then the
    -- progress row by its primary key. (The first version asked "who completed THIS item?" and scanned every learner's row of the item:
    -- 22 ms a learner with 5,000 learners, 300 ms without statistics; found by bench:training.)
    SELECT count(*)::integer, count(ip.item_id)::integer
      INTO total, done
      FROM lms.content_items i
      JOIN lms.content_modules m ON m.tenant_id = i.tenant_id AND m.id = i.module_id
      LEFT JOIN LATERAL (
        SELECT p.item_id
          FROM lms.course_participants cp
          JOIN lms.item_progress p ON p.tenant_id = cp.tenant_id AND p.participant_id = cp.id AND p.item_id = i.id AND p.status = 'completed'
         WHERE cp.tenant_id = i.tenant_id AND cp.offering_id = i.offering_id AND cp.membership_id = p_membership
         LIMIT 1 OFFSET 0) ip ON true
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
    ok := EXISTS (
      SELECT 1
        FROM (SELECT t.offering_id FROM lms.assignments t
            WHERE t.tenant_id = p_tenant AND t.item_id >= item AND t.item_id <= item ORDER BY t.item_id OFFSET 0) s
        CROSS JOIN LATERAL (SELECT p.id FROM lms.course_participants p
                             WHERE p.tenant_id = p_tenant AND p.offering_id = s.offering_id
                               AND p.membership_id >= p_membership AND p.membership_id <= p_membership
                             ORDER BY p.membership_id OFFSET 0) cp
        CROSS JOIN LATERAL (SELECT 1 FROM lms.submissions sb
                             WHERE sb.tenant_id = p_tenant AND sb.assignment_item_id = item
                               AND sb.participant_id >= cp.id AND sb.participant_id <= cp.id
                             ORDER BY sb.participant_id, sb.version_no OFFSET 0) x);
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
    IF evid IS NULL THEN
      SELECT coalesce(jsonb_object_agg(e.skill_id::text, jsonb_build_object('num', e.num, 'den', e.den)), '{}'::jsonb) INTO evid
        FROM lms.skill_evidence(p_tenant, p_program, ARRAY[p_membership], p_now) e;
    END IF;
    o_num := (evid -> sk.skill_id::text ->> 'num')::numeric;
    o_den := (evid -> sk.skill_id::text ->> 'den')::numeric;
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
    IF evid IS NULL THEN
      SELECT coalesce(jsonb_object_agg(e.skill_id::text, jsonb_build_object('num', e.num, 'den', e.den)), '{}'::jsonb) INTO evid
        FROM lms.skill_evidence(p_tenant, p_program, ARRAY[p_membership], p_now) e;
    END IF;
    SELECT sum((v ->> 'num')::numeric), sum((v ->> 'den')::numeric) INTO o_num, o_den FROM jsonb_each(evid) x(k, v);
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
