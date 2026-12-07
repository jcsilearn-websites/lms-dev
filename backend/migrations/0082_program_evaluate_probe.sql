-- Step 15, part A.7 (found by bench:training at 5,000 learners): the learning-completion rule of program_evaluate asked, for each required item,
-- "did anybody with this membership complete THIS item?" and so scanned every learner's progress row of the item (about 300 per item at 300 learners,
-- 5,000 per item at 5,000): 22 ms a learner with statistics, 300 ms without. It now probes by unique keys: the learner's participant row in the
-- item's offering, then the progress row by its primary key. The result is the same (the test suite of 0077 / 0078 is the proof); only the plan changes.
-- The skill-proficiency rules asked lms.skill_evidence once PER SKILL (6 ms each, six skills: 36 ms of the 40): it is now read once.
-- CREATE OR REPLACE keeps the owner and the grants; every SET clause is restated and CHECKED afterwards (as 0061 / 0065 / 0081 do).

CREATE TEMP TABLE _eval_before ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS sig,
       (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
       coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'lms' AND p.proname = 'program_evaluate';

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

DO $$
DECLARE
  bad text;
BEGIN
  SELECT string_agg(b.sig, '; ') INTO bad
    FROM _eval_before b
    LEFT JOIN (SELECT p.oid::regprocedure::text AS sig,
                      (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
                      coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
                 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'lms') a ON a.sig = b.sig
   WHERE a.sig IS NULL OR a.cfg IS DISTINCT FROM b.cfg OR a.acl IS DISTINCT FROM b.acl OR a.prosecdef IS DISTINCT FROM b.prosecdef
      OR a.provolatile IS DISTINCT FROM b.provolatile OR a.owner IS DISTINCT FROM b.owner;
  IF bad IS NOT NULL OR (SELECT count(*) FROM _eval_before) <> 1 THEN
    RAISE EXCEPTION 'a replaced function lost a setting or a grant: %', coalesce(bad, 'program_evaluate not found');
  END IF;
END
$$;
