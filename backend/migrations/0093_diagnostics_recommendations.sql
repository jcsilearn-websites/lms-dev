-- Step 15 C.3: placement tests (diagnostics) and rule-based recommendations.
--
-- A diagnostic is an ordinary assessment that a program names as its placement test. Its skill scores are made by THE scorer
-- (lms.skill_evidence, now with an optional "only this item"); nothing here scores an answer. Recommendations are rules over data: the
-- learner's weak skills, the skill tags of content, and the unlock rules.

-- the one scorer, with one more parameter (the default leaves every existing caller as it was)
DROP FUNCTION lms.skill_evidence(uuid, uuid, uuid[], timestamptz);
CREATE FUNCTION lms.skill_evidence(p_tenant uuid, p_program uuid, p_memberships uuid[], p_now timestamptz, p_only_item uuid DEFAULT NULL)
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
                          WHERE x.tenant_id = p_tenant AND x.offering_id = o.offering_id AND (p_only_item IS NULL OR x.item_id = p_only_item) OFFSET 0) s),
  tasks AS MATERIALIZED (
    SELECT s.item_id, s.offering_id FROM offs o
     CROSS JOIN LATERAL (SELECT x.item_id, x.offering_id FROM lms.assignments x
                          WHERE x.tenant_id = p_tenant AND x.offering_id = o.offering_id AND (p_only_item IS NULL OR x.item_id = p_only_item) OFFSET 0) s),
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
REVOKE ALL ON FUNCTION lms.skill_evidence(uuid, uuid, uuid[], timestamptz, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.skill_evidence(uuid, uuid, uuid[], timestamptz, uuid) TO lms_app;

-- any content item can be tagged with the skills it trains (a video or a reading is not an assessment)
ALTER TABLE lms.skill_tags DROP CONSTRAINT skill_tags_target_kind_check;
ALTER TABLE lms.skill_tags ADD CONSTRAINT skill_tags_target_kind_check
  CHECK (target_kind IN ('question', 'assessment_item', 'rubric_criterion', 'content_item'));

CREATE TABLE lms.placement_tests (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  item_id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, program_id),
  CONSTRAINT placement_tests_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT placement_tests_item_fk FOREIGN KEY (tenant_id, item_id)
    REFERENCES lms.content_items (tenant_id, id) ON DELETE CASCADE
);
-- the skill-gap profile a placement test seeds: personal data, written by the rollup run only
CREATE TABLE lms.diagnostic_scores (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  num numeric NOT NULL,
  den numeric NOT NULL,
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, program_id, membership_id, skill_id),
  CONSTRAINT diagnostic_scores_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX diagnostic_scores_member_idx ON lms.diagnostic_scores (tenant_id, membership_id);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['placement_tests', 'diagnostic_scores'] LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))', t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
GRANT SELECT, INSERT, DELETE ON lms.placement_tests TO lms_app;
GRANT UPDATE (item_id, updated_at) ON lms.placement_tests TO lms_app;
GRANT SELECT ON lms.diagnostic_scores TO lms_app;

-- naming (or changing) the placement test makes every learner of the program be computed again
CREATE TRIGGER skill_mark_placement AFTER INSERT OR UPDATE OR DELETE ON lms.placement_tests
  FOR EACH ROW EXECUTE FUNCTION lms.skill_mark_all_learners();

-- the rollup run seeds the profile together with the scores; the definition is changed where it writes them, and the change is checked
DO $mig$
DECLARE
  def text := pg_get_functiondef('lms.skill_rollup_run(uuid, timestamptz, integer)'::regprocedure);
  was text := 'FROM lms.skill_evidence(p_tenant, prog, claimed, p_now) e;';
  add_ text := $add$
      DELETE FROM lms.diagnostic_scores d WHERE d.tenant_id = p_tenant AND d.program_id = prog AND d.membership_id = ANY (claimed);
      INSERT INTO lms.diagnostic_scores (tenant_id, program_id, membership_id, skill_id, num, den, computed_at)
      SELECT p_tenant, prog, e.membership_id, e.skill_id, e.num, e.den, p_now
        FROM lms.placement_tests pt
        CROSS JOIN LATERAL lms.skill_evidence(p_tenant, prog, claimed, p_now, pt.item_id) e
       WHERE pt.tenant_id = p_tenant AND pt.program_id = prog
         -- a removed (or erased) member gets no profile again
         AND EXISTS (SELECT 1 FROM lms.tenant_memberships tm
                      WHERE tm.tenant_id = p_tenant AND tm.id = e.membership_id AND tm.status = 'active');$add$;
BEGIN
  IF position(was IN def) = 0 THEN RAISE EXCEPTION 'skill_rollup_run no longer contains the insert this migration extends'; END IF;
  EXECUTE replace(def, was, was || add_);
END
$mig$;

-- ------------------------------------------------------------------ the rules, as data
CREATE FUNCTION lms.recommendation_settings(p_tenant uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT '{"targetPercent":60,"maxItems":5,"maxPrograms":3,"showLocked":true}'::jsonb
         || coalesce((SELECT s.value FROM lms.tenant_settings s WHERE s.tenant_id = p_tenant AND s.key = 'recommendations'), '{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION lms.recommendation_settings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recommendation_settings(uuid) TO lms_app;

-- One learner's gaps in one program: for every skill of the program, the score so far (or, before any, the placement test's), against the
-- skill's minimum (or the college's target). A skill with no evidence at all is not a gap: nothing is known about it.
CREATE FUNCTION lms.skill_gaps(p_tenant uuid, p_program uuid, p_membership uuid)
RETURNS TABLE (skill_id uuid, percent numeric, target numeric, source text, weak boolean)
LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT ps.skill_id, x.percent, t.target, x.source, coalesce(x.percent < t.target, false)
    FROM lms.program_skills ps
    CROSS JOIN LATERAL (SELECT coalesce(ps.min_percent, (lms.recommendation_settings(p_tenant) ->> 'targetPercent')::numeric) AS target) t
    LEFT JOIN lms.learner_skill_scores s ON s.tenant_id = ps.tenant_id AND s.program_id = ps.program_id
          AND s.membership_id = p_membership AND s.skill_id = ps.skill_id AND s.den > 0
    LEFT JOIN lms.diagnostic_scores d ON d.tenant_id = ps.tenant_id AND d.program_id = ps.program_id
          AND d.membership_id = p_membership AND d.skill_id = ps.skill_id AND d.den > 0
    CROSS JOIN LATERAL (SELECT CASE WHEN s.den > 0 THEN round(s.num * 100 / s.den, 1) WHEN d.den > 0 THEN round(d.num * 100 / d.den, 1) END AS percent,
                               CASE WHEN s.den > 0 THEN 'work' WHEN d.den > 0 THEN 'placement' END AS source) x
   WHERE ps.tenant_id = p_tenant AND ps.program_id = p_program
$$;
REVOKE ALL ON FUNCTION lms.skill_gaps(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.skill_gaps(uuid, uuid, uuid) TO lms_app;

-- The next items for the weak skills: content of the program that is tagged with one of them, visible to the learner, not completed and
-- not the placement test. Open ones first (weakest skill first, then course order); locked ones say so.
CREATE FUNCTION lms.recommended_items(p_tenant uuid, p_program uuid, p_membership uuid, p_now timestamptz)
RETURNS TABLE (item_id uuid, offering_id uuid, title text, kind text, skill_id uuid, skill_name text, percent numeric, locked boolean)
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  WITH weak AS MATERIALIZED (
    SELECT g.skill_id, g.percent FROM lms.skill_gaps(p_tenant, p_program, p_membership) g WHERE g.weak),
  tagged AS (
    SELECT t.target_id AS item_id, w.skill_id, w.percent
      FROM weak w
      JOIN lms.skill_tags t ON t.tenant_id = p_tenant AND t.skill_id = w.skill_id AND t.target_kind IN ('content_item', 'assessment_item')),
  best AS (
    -- one line per item: its weakest skill
    SELECT DISTINCT ON (item_id) item_id, skill_id, percent FROM tagged ORDER BY item_id, percent, skill_id),
  cand AS (
    SELECT i.id AS item_id, i.offering_id, i.title, i.kind::text AS kind, b.skill_id, s.name AS skill_name, b.percent,
           lms.unlock_blocked(p_tenant, cp.id, i.id, i.module_id, p_now) IS NOT NULL AS locked,
           st.position AS stage_pos, m.position AS module_pos, i.position AS item_pos
      FROM best b
      JOIN lms.content_items i ON i.tenant_id = p_tenant AND i.id = b.item_id AND i.deleted_at IS NULL AND i.published
      JOIN lms.content_modules m ON m.tenant_id = p_tenant AND m.id = i.module_id AND m.deleted_at IS NULL AND m.published
      JOIN lms.course_offerings o ON o.tenant_id = p_tenant AND o.id = i.offering_id AND o.status = 'published'
      JOIN lms.stage_offerings so ON so.tenant_id = p_tenant AND so.program_id = p_program AND so.offering_id = i.offering_id
      JOIN lms.training_stages st ON st.tenant_id = p_tenant AND st.id = so.stage_id
      JOIN lms.course_participants cp ON cp.tenant_id = p_tenant AND cp.offering_id = i.offering_id AND cp.membership_id = p_membership
                                     AND cp.participation = 'learner' AND cp.status = 'active'
      JOIN lms.skills s ON s.tenant_id = p_tenant AND s.id = b.skill_id
     WHERE coalesce(greatest(i.available_from, m.available_from), '-infinity'::timestamptz) <= p_now
       AND NOT EXISTS (SELECT 1 FROM lms.item_progress ip WHERE ip.tenant_id = p_tenant AND ip.participant_id = cp.id
                          AND ip.item_id = i.id AND ip.status = 'completed')
       AND NOT EXISTS (SELECT 1 FROM lms.placement_tests pt WHERE pt.tenant_id = p_tenant AND pt.program_id = p_program AND pt.item_id = i.id))
  SELECT c.item_id, c.offering_id, c.title, c.kind, c.skill_id, c.skill_name, c.percent, c.locked
    FROM cand c
   WHERE NOT c.locked OR (lms.recommendation_settings(p_tenant) ->> 'showLocked')::boolean
   ORDER BY c.locked, c.percent, c.stage_pos, c.module_pos, c.item_pos, c.item_id
   LIMIT (lms.recommendation_settings(p_tenant) ->> 'maxItems')::integer
$$;
REVOKE ALL ON FUNCTION lms.recommended_items(uuid, uuid, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recommended_items(uuid, uuid, uuid, timestamptz) TO lms_app;

-- other active programs of the college that train a weak skill and that the learner is not in
CREATE FUNCTION lms.recommended_programs(p_tenant uuid, p_program uuid, p_membership uuid)
RETURNS TABLE (program_id uuid, title text, skill_id uuid, skill_name text, percent numeric)
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  SELECT x.program_id, x.title, x.skill_id, x.skill_name, x.percent
    FROM (SELECT DISTINCT ON (p.id) p.id AS program_id, p.title, g.skill_id, s.name AS skill_name, g.percent
            FROM lms.skill_gaps(p_tenant, p_program, p_membership) g
            JOIN lms.program_skills ps ON ps.tenant_id = p_tenant AND ps.skill_id = g.skill_id AND ps.program_id <> p_program
            JOIN lms.training_programs p ON p.tenant_id = p_tenant AND p.id = ps.program_id AND p.status = 'active'
            JOIN lms.skills s ON s.tenant_id = p_tenant AND s.id = g.skill_id
           WHERE g.weak AND NOT EXISTS (SELECT 1 FROM lms.batch_learners bl WHERE bl.tenant_id = p_tenant AND bl.program_id = p.id
                                           AND bl.membership_id = p_membership AND bl.status = 'active')
           ORDER BY p.id, g.percent, g.skill_id) x
   ORDER BY x.percent, x.program_id
   LIMIT (lms.recommendation_settings(p_tenant) ->> 'maxPrograms')::integer
$$;
REVOKE ALL ON FUNCTION lms.recommended_programs(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recommended_programs(uuid, uuid, uuid) TO lms_app;
