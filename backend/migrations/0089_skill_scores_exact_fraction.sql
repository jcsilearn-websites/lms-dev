-- Part C, step 0: a skill score is made from the EXACT fraction of each question, not from its rounded mark.
-- attempt_questions.score is rounded to 2 decimals (lms.score_answer): a 1-point question with 2 of 3 parts right stores 0.67, and a skill
-- score built from it said 67.0 % where the truth is 66.7 %. The marks of attempts are unchanged; only the skill evidence is recomputed.
--
-- Exactness: every denominator of partial credit is at most 20 (options 10, parts 20), so each earned value is counted in units of
-- 1 / lcm(1..20) = 232792560 as a whole multiple, summed, and divided once. A threshold equal to the true ratio compares equal (the sum is then
-- a terminating decimal and the division is exact). Pooled sums of several rows are rounded at 12 places before they are compared.

CREATE FUNCTION lms.skill_earned(p_type text, p_key jsonb, p_answer jsonb, p_points numeric, p_score numeric)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SET search_path = lms, pg_temp
AS $$
DECLARE
  right_n integer;
  total_n integer;
  wrong_n integer;
BEGIN
  IF p_type = 'multiple_choice' AND coalesce((p_key ->> 'partial')::boolean, false) THEN
    SELECT count(*) FILTER (WHERE p_key -> 'correct' ? x.v), count(*) FILTER (WHERE NOT p_key -> 'correct' ? x.v)
      INTO right_n, wrong_n
      FROM (SELECT DISTINCT e AS v FROM jsonb_array_elements_text(
              CASE WHEN jsonb_typeof(p_answer -> 'o') = 'array' THEN p_answer -> 'o' ELSE '[]'::jsonb END) e) x;
    right_n := greatest(0, right_n - wrong_n);
    total_n := greatest(jsonb_array_length(p_key -> 'correct'), 1);
  ELSIF p_type = 'listening' OR (p_type IN ('matching', 'ordering', 'fill_blank') AND coalesce((p_key ->> 'partial')::boolean, false)) THEN
    SELECT s.right_n, s.total_n INTO right_n, total_n FROM lms.score_parts(p_type, p_key, p_answer) s;
  END IF;
  -- the fraction stands only for the mark it explains: a regrade that gave credit, or a person's mark, is the mark itself
  IF coalesce(total_n, 0) > 0 AND 232792560 % total_n = 0 AND p_score = round(p_points * right_n / total_n, 2) THEN
    RETURN p_points * right_n * (232792560 / total_n);
  END IF;
  RETURN coalesce(p_score, 0) * 232792560;
END
$$;
REVOKE ALL ON FUNCTION lms.skill_earned(text, jsonb, jsonb, numeric, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.skill_earned(text, jsonb, jsonb, numeric, numeric) TO lms_app;

-- same signature, grants and settings as 0084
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
    SELECT b.membership_id, g.skill_id, g.weight::numeric * e.earned AS n, g.weight::numeric * aq.points AS d
      FROM best b
      -- attempt_questions primary key (tenant, attempt, position)
      CROSS JOIN LATERAL (SELECT x.question_id, x.assessment_item_id, x.score, x.points, x.answer, x.manual_state, x.scored_version_id
                            FROM lms.attempt_questions x
                           WHERE x.tenant_id = p_tenant AND x.attempt_id = b.attempt_id AND NOT x.dropped OFFSET 0) aq
      -- the key is read only where the stored score can be a rounded part (an automatic mark of an answered question)
      LEFT JOIN LATERAL (SELECT v.type, v.answer_key FROM lms.question_versions v
                          WHERE v.tenant_id = p_tenant AND v.id = aq.scored_version_id AND aq.manual_state = 'na' AND aq.answer IS NOT NULL
                         OFFSET 0) qv ON true
      CROSS JOIN LATERAL (SELECT lms.skill_earned(qv.type, qv.answer_key, aq.answer, aq.points, aq.score) AS earned OFFSET 0) e
      CROSS JOIN LATERAL (
        SELECT t.skill_id, t.weight FROM lms.skill_tags t
         WHERE t.tenant_id = p_tenant AND t.target_kind = 'question' AND t.target_id = aq.question_id
        UNION ALL
        SELECT t.skill_id, t.weight FROM lms.skill_tags t
         WHERE t.tenant_id = p_tenant AND t.target_kind = 'assessment_item' AND t.target_id = aq.assessment_item_id
           AND NOT EXISTS (SELECT 1 FROM lms.skill_tags q2
                            WHERE q2.tenant_id = p_tenant AND q2.target_kind = 'question' AND q2.target_id = aq.question_id)) g),
  r_ev AS (
    SELECT pt.membership_id, t.skill_id, t.weight::numeric * (gr.rubric_selection -> (c ->> 'id') ->> 'points')::numeric * 232792560 AS n,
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
  -- n was counted in units of 1 / 232792560 (every term a whole multiple): ONE division here, exact whenever the sum is a decimal
  SELECT e.membership_id, e.skill_id, trim_scale(round(sum(e.n)::numeric(60, 30) / 232792560, 24)), sum(e.d), count(*)::integer
    FROM allev e GROUP BY e.membership_id, e.skill_id
$$;

-- The evaluator pools the skills of a program when there is no final assessment: round the pooled sum. Only that line changes; the
-- definition is read from the database so that every setting and grant stays, and the change is checked.
DO $mig$
DECLARE
  def text := pg_get_functiondef('lms.program_evaluate(uuid, uuid, uuid, timestamptz)'::regprocedure);
  was text := 'SELECT sum((v ->> ''num'')::numeric), sum((v ->> ''den'')::numeric) INTO o_num, o_den FROM jsonb_each(evid) x(k, v);';
  now_ text := 'SELECT trim_scale(round(sum((v ->> ''num'')::numeric), 12)), sum((v ->> ''den'')::numeric) INTO o_num, o_den FROM jsonb_each(evid) x(k, v);';
BEGIN
  IF position(was IN def) = 0 THEN RAISE EXCEPTION 'program_evaluate no longer contains the pooled sum this migration changes'; END IF;
  EXECUTE replace(def, was, now_);
END
$mig$;

-- scores computed before this change are made again by the next rollup run
INSERT INTO lms.skill_dirty (tenant_id, membership_id)
SELECT DISTINCT bl.tenant_id, bl.membership_id FROM lms.batch_learners bl WHERE bl.status = 'active'
ON CONFLICT (tenant_id, membership_id) DO NOTHING;
