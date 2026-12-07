-- Step 15 part B: more question types in the same bank and attempt engine. Nothing about the six existing types changes.
--   matching    presentation.options (left) + presentation.targets (right)   key {pairs: {leftId: targetId}, partial}
--   ordering    presentation.options (stored in id order, so the order says nothing)   key {order: [ids], partial}
--   fill_blank  presentation.blanks [{id, label}]   key {blanks: {id: [accepted]}, ignoreCase, collapseSpace, partial}
--   listening   presentation.audio {fileId} + presentation.items [{id, kind: choice|blank|text, prompt, options?}]
--               key {items: {id: {correct: [ids]} | {accepted: [...]}}, ignoreCase, collapseSpace}   (always partial: per item)
--   writing     presentation.criteria (what the learner is judged on) + maxWords   key {rubric: {...}}   graded by a person
--   speaking    presentation.maxSeconds + criteria when a rubric is set   answer {r: recording id}        graded by a person
-- A manual answer leaves the attempt 'submitted' (pending review) as an essay does: every reader of scores takes 'graded' attempts only.

ALTER TABLE lms.question_versions DROP CONSTRAINT question_versions_type_check;
ALTER TABLE lms.question_versions ADD CONSTRAINT question_versions_type_check CHECK (type IN
  ('single_choice', 'multiple_choice', 'true_false', 'numeric', 'short_answer', 'essay',
   'matching', 'ordering', 'fill_blank', 'listening', 'writing', 'speaking'));

-- the audio prompt of a listening question: checked as audio (type from the bytes, length) when its upload is confirmed
ALTER TABLE lms.files ADD COLUMN audio_prompt boolean NOT NULL DEFAULT false;

-- what the grader chose, criterion by criterion: { criterionId: { levelId, points } }
ALTER TABLE lms.attempt_questions ADD COLUMN rubric_selection jsonb CHECK (octet_length(rubric_selection::text) <= 20000);
GRANT UPDATE (rubric_selection) ON lms.attempt_questions TO lms_app;

-- the comparison of a typed answer under the question's own rules (both default to on)
CREATE FUNCTION lms.norm_answer(p text, p_ignore_case boolean, p_collapse_space boolean)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = lms, pg_temp
AS $$
  SELECT CASE WHEN coalesce(p_ignore_case, true) THEN lower(s.v) ELSE s.v END
    FROM (SELECT CASE WHEN coalesce(p_collapse_space, true)
                      THEN regexp_replace(btrim(normalize(coalesce(p, ''), NFKC), E' \t\n\r\f\u000b'), '\s+', ' ', 'g')
                      ELSE normalize(coalesce(p, ''), NFKC) END AS v) s
$$;
REVOKE ALL ON FUNCTION lms.norm_answer(text, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.norm_answer(text, boolean, boolean) TO lms_app;

CREATE FUNCTION lms.text_accepted(p_accepted jsonb, p_given text, p_ignore_case boolean, p_collapse_space boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = lms, pg_temp
AS $$
  SELECT lms.norm_answer(p_given, p_ignore_case, p_collapse_space) <> ''
     AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(coalesce(p_accepted, '[]'::jsonb)) a
                  WHERE lms.norm_answer(a, p_ignore_case, p_collapse_space) = lms.norm_answer(p_given, p_ignore_case, p_collapse_space))
$$;
REVOKE ALL ON FUNCTION lms.text_accepted(jsonb, text, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.text_accepted(jsonb, text, boolean, boolean) TO lms_app;

-- the new automatic types: how many parts there are and how many are right (counted exactly; one rounding afterwards)
CREATE FUNCTION lms.score_parts(p_type text, p_key jsonb, p_answer jsonb, OUT right_n integer, OUT total_n integer)
LANGUAGE plpgsql IMMUTABLE SET search_path = lms, pg_temp
AS $$
DECLARE
  ic boolean := coalesce((p_key ->> 'ignoreCase')::boolean, true);
  cs boolean := coalesce((p_key ->> 'collapseSpace')::boolean, true);
BEGIN
  IF p_type = 'matching' THEN
    SELECT count(*), count(*) FILTER (WHERE p_answer -> 'm' ->> k.key = k.value)
      INTO total_n, right_n FROM jsonb_each_text(p_key -> 'pairs') k;
  ELSIF p_type = 'ordering' THEN
    SELECT count(*), count(*) FILTER (WHERE p_answer -> 's' ->> (k.n - 1)::integer = k.id)
      INTO total_n, right_n FROM jsonb_array_elements_text(p_key -> 'order') WITH ORDINALITY k(id, n);
  ELSIF p_type = 'fill_blank' THEN
    SELECT count(*), count(*) FILTER (WHERE lms.text_accepted(k.value, p_answer -> 'b' ->> k.key, ic, cs))
      INTO total_n, right_n FROM jsonb_each(p_key -> 'blanks') k;
  ELSE -- listening: an item is right or wrong as a whole
    SELECT count(*), count(*) FILTER (WHERE
             CASE WHEN k.value ? 'correct'
                  THEN (SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') FROM jsonb_array_elements_text(
                          CASE WHEN jsonb_typeof(p_answer -> 'i' -> k.key -> 'o') = 'array' THEN p_answer -> 'i' -> k.key -> 'o' ELSE '[]'::jsonb END) x)
                       = (SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM jsonb_array_elements_text(k.value -> 'correct') x)
                  ELSE lms.text_accepted(k.value -> 'accepted', p_answer -> 'i' -> k.key ->> 't', ic, cs) END)
      INTO total_n, right_n FROM jsonb_each(p_key -> 'items') k;
  END IF;
END
$$;
REVOKE ALL ON FUNCTION lms.score_parts(text, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.score_parts(text, jsonb, jsonb) TO lms_app;

CREATE OR REPLACE FUNCTION lms.score_answer(p_type text, p_key jsonb, p_answer jsonb, p_points numeric)
RETURNS lms.score_result
LANGUAGE plpgsql IMMUTABLE SET search_path = lms, pg_temp
AS $$
DECLARE
  picked text[];
  correct text[];
  right_n integer;
  wrong_n integer;
  total_n integer;
  v numeric;
  tol numeric;
  txt text;
BEGIN
  IF p_answer IS NULL OR p_answer = 'null'::jsonb THEN RETURN ROW(0, false)::lms.score_result; END IF;
  IF p_type IN ('single_choice', 'true_false', 'multiple_choice') THEN
    SELECT coalesce(array_agg(DISTINCT x), '{}') INTO picked
      FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_answer -> 'o') = 'array' THEN p_answer -> 'o' ELSE '[]'::jsonb END) x;
    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO correct FROM jsonb_array_elements_text(p_key -> 'correct') x;
    IF cardinality(picked) = 0 THEN RETURN ROW(0, false)::lms.score_result; END IF;
    IF p_type <> 'multiple_choice' THEN
      RETURN ROW(CASE WHEN cardinality(picked) = 1 AND picked = correct THEN p_points ELSE 0 END, false)::lms.score_result;
    END IF;
    right_n := (SELECT count(*) FROM unnest(picked) x WHERE x = ANY (correct));
    wrong_n := cardinality(picked) - right_n;
    IF coalesce((p_key ->> 'partial')::boolean, false) THEN
      RETURN ROW(round(p_points * greatest(0, right_n - wrong_n)::numeric / greatest(cardinality(correct), 1), 2), false)::lms.score_result;
    END IF;
    RETURN ROW(CASE WHEN wrong_n = 0 AND right_n = cardinality(correct) THEN p_points ELSE 0 END, false)::lms.score_result;
  ELSIF p_type = 'numeric' THEN
    BEGIN
      v := (p_answer ->> 'n')::numeric;
    EXCEPTION WHEN others THEN
      RETURN ROW(0, false)::lms.score_result;
    END;
    IF v IS NULL THEN RETURN ROW(0, false)::lms.score_result; END IF;
    tol := coalesce((p_key ->> 'tolerance')::numeric, 0);
    IF coalesce(p_key ->> 'mode', 'absolute') = 'percent' THEN tol := abs((p_key ->> 'value')::numeric) * tol / 100; END IF;
    RETURN ROW(CASE WHEN abs(v - (p_key ->> 'value')::numeric) <= tol + 0.000000001 THEN p_points ELSE 0 END, false)::lms.score_result;
  ELSIF p_type = 'short_answer' THEN
    txt := lms.norm_text(p_answer ->> 't');
    IF txt = '' THEN RETURN ROW(0, false)::lms.score_result; END IF;
    IF coalesce(p_key ->> 'mode', 'auto') = 'manual' THEN RETURN ROW(0, true)::lms.score_result; END IF;
    RETURN ROW(CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_key -> 'accepted') a WHERE lms.norm_text(a) = txt)
                    THEN p_points ELSE 0 END, false)::lms.score_result;
  ELSIF p_type IN ('matching', 'ordering', 'fill_blank', 'listening') THEN
    SELECT s.right_n, s.total_n INTO right_n, total_n FROM lms.score_parts(p_type, p_key, p_answer) s;
    IF coalesce(total_n, 0) = 0 THEN RETURN ROW(0, false)::lms.score_result; END IF;
    IF p_type = 'listening' OR coalesce((p_key ->> 'partial')::boolean, false) THEN
      RETURN ROW(round(p_points * right_n / total_n, 2), false)::lms.score_result;
    END IF;
    RETURN ROW(CASE WHEN right_n = total_n THEN p_points ELSE 0 END, false)::lms.score_result;
  ELSIF p_type = 'speaking' THEN -- a person grades the recording; no recording is a plain zero
    RETURN ROW(0, coalesce(p_answer ->> 'r', '') <> '')::lms.score_result;
  ELSE -- essay and writing: a person grades the text (an empty one is a plain zero)
    RETURN ROW(0, btrim(coalesce(p_answer ->> 't', '')) <> '')::lms.score_result;
  END IF;
END
$$;

-- the ids a regrade must find unchanged: re-keying is refused when the parts of the question changed
CREATE FUNCTION lms.question_shape(p_presentation jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = lms, pg_temp
AS $$
  SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM (
    SELECT 'o:' || (e ->> 'id') AS x FROM jsonb_array_elements(coalesce(p_presentation -> 'options', '[]'::jsonb)) e
    UNION ALL SELECT 't:' || (e ->> 'id') FROM jsonb_array_elements(coalesce(p_presentation -> 'targets', '[]'::jsonb)) e
    UNION ALL SELECT 'b:' || (e ->> 'id') FROM jsonb_array_elements(coalesce(p_presentation -> 'blanks', '[]'::jsonb)) e
    UNION ALL SELECT 'i:' || (e ->> 'id') || ':' || (e ->> 'kind') FROM jsonb_array_elements(coalesce(p_presentation -> 'items', '[]'::jsonb)) e
    UNION ALL SELECT 'io:' || (e ->> 'id') || ':' || (o ->> 'id') FROM jsonb_array_elements(coalesce(p_presentation -> 'items', '[]'::jsonb)) e,
                     jsonb_array_elements(coalesce(e -> 'options', '[]'::jsonb)) o
  ) q
$$;
REVOKE ALL ON FUNCTION lms.question_shape(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.question_shape(jsonb) TO lms_app;

-- the extra fields of the new types as a learner may see them. Targets are shown in an order drawn from the seed (the attempt),
-- the same at every reload. Nothing here comes from the answer key.
CREATE FUNCTION lms.question_public(p_presentation jsonb, p_seed uuid)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = lms, pg_temp
AS $$
  SELECT coalesce(jsonb_object_agg(x.k, x.v) FILTER (WHERE x.v IS NOT NULL AND x.v <> 'null'::jsonb), '{}'::jsonb) FROM jsonb_each(jsonb_build_object(
    'targets', (SELECT jsonb_agg(e ORDER BY md5(p_seed::text || (e ->> 'id'))) FROM jsonb_array_elements(p_presentation -> 'targets') e),
    'blanks', p_presentation -> 'blanks',
    'items', p_presentation -> 'items',
    'audio', p_presentation -> 'audio',
    'criteria', p_presentation -> 'criteria',
    'maxSeconds', p_presentation -> 'maxSeconds')) x(k, v)
$$;
REVOKE ALL ON FUNCTION lms.question_public(jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.question_public(jsonb, uuid) TO lms_app;

-- attempt_read and attempt_result as in 0029, plus the public fields of the new types (and, in a result, the grader's rubric choices)
CREATE OR REPLACE FUNCTION lms.attempt_read(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid, p_grace integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  att lms.attempts;
  s lms.assessments;
  title text;
BEGIN
  SELECT a.* INTO att FROM lms.attempts a
   WHERE a.tenant_id = p_tenant AND a.id = p_attempt AND a.offering_id = p_offering
     AND EXISTS (SELECT 1 FROM lms.course_participants cp
                   JOIN lms.tenant_memberships tm ON tm.tenant_id = cp.tenant_id AND tm.id = cp.membership_id
                  WHERE cp.tenant_id = a.tenant_id AND cp.id = a.participant_id AND cp.status = 'active'
                    AND tm.user_id = p_user AND tm.status = 'active');
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF att.status = 'in_progress' AND now() > att.deadline_at + make_interval(secs => p_grace) THEN
    PERFORM lms.attempts_finalize(ARRAY[p_tenant], ARRAY[att.id], 'deadline');
    SELECT * INTO att FROM lms.attempts WHERE tenant_id = p_tenant AND id = p_attempt;
  END IF;
  SELECT * INTO s FROM lms.assessments WHERE tenant_id = p_tenant AND item_id = att.assessment_item_id;
  SELECT i.title INTO title FROM lms.content_items i WHERE i.tenant_id = p_tenant AND i.id = att.assessment_item_id;
  RETURN jsonb_build_object(
    'result', 'ok',
    'attempt', jsonb_build_object(
      'id', att.id, 'itemId', att.assessment_item_id, 'title', title, 'kind', s.kind, 'attemptNo', att.attempt_no,
      'status', att.status, 'startedAt', att.started_at, 'deadlineAt', att.deadline_at, 'serverNow', now(),
      'submittedAt', att.submitted_at),
    'questions', CASE WHEN att.status <> 'in_progress' THEN '[]'::jsonb ELSE coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'position', aq.position, 'type', v.type, 'points', aq.points,
               'stem', v.presentation -> 'stem',
               'images', coalesce(v.presentation -> 'images', '[]'::jsonb),
               'maxWords', v.presentation -> 'maxWords',
               'options', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o ->> 'id', 'text', o -> 'text')
                                                     ORDER BY array_position(aq.option_order, o ->> 'id'))
                                      FROM jsonb_array_elements(coalesce(v.presentation -> 'options', '[]'::jsonb)) o), '[]'::jsonb),
               'answer', aq.answer, 'rev', aq.rev, 'flagged', aq.flagged)
             || lms.question_public(v.presentation, aq.attempt_id) ORDER BY aq.position)
        FROM lms.attempt_questions aq
        JOIN LATERAL (SELECT vv.type, vv.presentation FROM lms.question_versions vv
                       WHERE vv.tenant_id = aq.tenant_id AND vv.id = aq.question_version_id OFFSET 0) v ON true
       WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt), '[]'::jsonb) END);
END
$$;

CREATE OR REPLACE FUNCTION lms.attempt_result(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  att lms.attempts;
  s lms.assessments;
  eff_close timestamptz;
  show_score boolean;
  show_answers boolean;
BEGIN
  SELECT a.* INTO att FROM lms.attempts a
   WHERE a.tenant_id = p_tenant AND a.id = p_attempt AND a.offering_id = p_offering
     AND EXISTS (SELECT 1 FROM lms.course_participants cp
                   JOIN lms.tenant_memberships tm ON tm.tenant_id = cp.tenant_id AND tm.id = cp.membership_id
                  WHERE cp.tenant_id = a.tenant_id AND cp.id = a.participant_id
                    AND tm.user_id = p_user AND tm.status = 'active');
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF att.status = 'in_progress' THEN RETURN jsonb_build_object('result', 'in_progress'); END IF;
  SELECT * INTO s FROM lms.assessments WHERE tenant_id = p_tenant AND item_id = att.assessment_item_id;
  eff_close := lms.assessment_effective_close(p_tenant, att.assessment_item_id);
  show_score := lms.results_visible(s.results_visibility, eff_close, att.released_at);
  show_answers := show_score AND att.status = 'graded'
                  AND lms.results_visible(s.answers_visibility, eff_close, att.released_at);
  IF NOT show_score THEN
    RETURN jsonb_build_object('result', 'not_released', 'attempt', jsonb_build_object(
      'id', att.id, 'attemptNo', att.attempt_no, 'status', att.status, 'submittedAt', att.submitted_at));
  END IF;
  RETURN jsonb_build_object(
    'result', 'ok',
    'attempt', jsonb_build_object(
      'id', att.id, 'itemId', att.assessment_item_id, 'attemptNo', att.attempt_no, 'status', att.status,
      'submittedAt', att.submitted_at, 'feedback', att.feedback,
      'pendingGrading', att.status = 'submitted',
      'score', CASE WHEN att.status = 'graded' THEN att.score END,
      'maxScore', CASE WHEN att.status = 'graded' THEN att.max_score END,
      'percent', CASE WHEN att.status = 'graded' AND att.max_score > 0 THEN round(att.score * 100 / att.max_score, 2) END,
      'passed', CASE WHEN att.status = 'graded' AND s.passing_score IS NOT NULL AND att.max_score > 0
                     THEN att.score * 100 / att.max_score >= s.passing_score END,
      'answersShown', show_answers),
    'questions', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'position', aq.position, 'type', v.type, 'points', aq.points, 'dropped', aq.dropped,
          'stem', v.presentation -> 'stem', 'images', coalesce(v.presentation -> 'images', '[]'::jsonb),
          'options', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o ->> 'id', 'text', o -> 'text')
                                                ORDER BY array_position(aq.option_order, o ->> 'id'))
                                 FROM jsonb_array_elements(coalesce(v.presentation -> 'options', '[]'::jsonb)) o), '[]'::jsonb),
          'answer', aq.answer,
          'score', CASE WHEN att.status = 'graded' OR aq.manual_state <> 'pending' THEN aq.score END,
          'pendingGrading', aq.manual_state = 'pending',
          'feedback', aq.feedback, 'rubric', aq.rubric_selection)
        || lms.question_public(v.presentation, aq.attempt_id)
        || CASE WHEN show_answers THEN jsonb_build_object('key', k.answer_key) ELSE '{}'::jsonb END
        ORDER BY aq.position)
        FROM lms.attempt_questions aq
        JOIN LATERAL (SELECT vv.type, vv.presentation FROM lms.question_versions vv
                       WHERE vv.tenant_id = aq.tenant_id AND vv.id = aq.question_version_id OFFSET 0) v ON true
        JOIN LATERAL (SELECT vk.answer_key FROM lms.question_versions vk
                       WHERE vk.tenant_id = aq.tenant_id AND vk.id = aq.scored_version_id OFFSET 0) k ON true
       WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt), '[]'::jsonb));
END
$$;

-- An attempt that waits for a person is "not yet evaluated", never zero: every score reader already takes 'graded' attempts only; the
-- evaluator says so in words, and a final that waits gives no level.
CREATE FUNCTION lms.attempt_awaiting_review(p_tenant uuid, p_membership uuid, p_item uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM (SELECT t.offering_id FROM lms.assessments t
              WHERE t.tenant_id = p_tenant AND t.item_id >= p_item AND t.item_id <= p_item ORDER BY t.item_id OFFSET 0) s
      CROSS JOIN LATERAL (SELECT p.id FROM lms.course_participants p
                           WHERE p.tenant_id = p_tenant AND p.offering_id = s.offering_id
                             AND p.membership_id >= p_membership AND p.membership_id <= p_membership
                           ORDER BY p.membership_id OFFSET 0) cp
      CROSS JOIN LATERAL (SELECT x.status FROM lms.attempts x
                           WHERE x.tenant_id = p_tenant AND x.assessment_item_id = p_item
                             AND x.participant_id >= cp.id AND x.participant_id <= cp.id
                           ORDER BY x.participant_id, x.attempt_no OFFSET 0) a
     WHERE a.status = 'submitted')
$$;
REVOKE ALL ON FUNCTION lms.attempt_awaiting_review(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.attempt_awaiting_review(uuid, uuid, uuid) TO lms_app;

-- program_evaluate as in 0084, with that reason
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
  waiting boolean := false;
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
      'reason', CASE WHEN o_num IS NULL THEN 'the assessment has no passing score' WHEN ok THEN 'passed'
                     WHEN lms.attempt_awaiting_review(p_tenant, p_membership, item) THEN 'awaiting review'
                     WHEN ba.score IS NULL THEN 'not attempted' ELSE 'below the passing score' END));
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
    waiting := lms.attempt_awaiting_review(p_tenant, p_membership, prog.final_item_id);
    IF coalesce((prog.completion_rules ->> 'finalPassed')::boolean, false) THEN
      n_rules := n_rules + 1;
      SELECT s.passing_score INTO pass_score FROM lms.assessments s WHERE s.tenant_id = p_tenant AND s.item_id = prog.final_item_id;
      ok := o_num IS NOT NULL AND pass_score IS NOT NULL AND o_num * 100 >= pass_score * o_den;
      rules := rules || jsonb_build_array(jsonb_build_object('rule', 'final_passed', 'passed', ok, 'required', pass_score,
        'actual', CASE WHEN o_num IS NULL THEN NULL ELSE jsonb_build_object('score', o_num, 'max', o_den) END,
        'reason', CASE WHEN pass_score IS NULL THEN 'the final assessment has no passing score' WHEN ok THEN 'passed'
                       WHEN waiting THEN 'awaiting review' WHEN o_num IS NULL THEN 'not attempted' ELSE 'below the passing score' END));
      all_ok := all_ok AND ok;
    END IF;
    IF (prog.completion_rules ->> 'minFinalPercent') IS NOT NULL THEN
      n_rules := n_rules + 1;
      min_final := (prog.completion_rules ->> 'minFinalPercent')::numeric;
      ok := o_num IS NOT NULL AND o_num * 100 >= min_final * o_den;
      rules := rules || jsonb_build_array(jsonb_build_object('rule', 'minimum_final_score', 'passed', ok, 'required', min_final,
        'actual', CASE WHEN o_num IS NULL THEN NULL ELSE jsonb_build_object('percent', lms.round_frac(o_num * 100, o_den, 'half_up', 2)) END,
        'reason', CASE WHEN ok THEN 'met' WHEN waiting THEN 'awaiting review' WHEN o_num IS NULL THEN 'not attempted'
                       ELSE 'below the minimum' END));
      all_ok := all_ok AND ok;
    END IF;
  END IF;

  IF n_rules = 0 THEN
    rules := rules || jsonb_build_array(jsonb_build_object('rule', 'rules_configured', 'passed', false, 'required', true,
      'actual', false, 'reason', 'no completion rules are set for this program'));
    all_ok := false;
  END IF;

  -- the level: the final percentage; with no final assessment, all skill evidence of the program together. Exact: n x 100 >= min x d.
  IF o_den IS NULL AND NOT waiting THEN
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
    'reason', CASE WHEN o_den IS NULL AND waiting THEN 'awaiting review' WHEN o_den IS NULL THEN 'no score yet'
                   WHEN ok THEN lvl ELSE 'below the lowest level' END));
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
