-- Step 15, part A.1 (ADR 0028): training programs (stages -> offerings), batches (cohorts), skills and their tags, unlock rules.
-- "program" / "batch" of the ACADEMIC structure already exist (0011): these are `training_*`.
-- Every table: tenant_id, RLS enabled and forced, composite tenant foreign keys, history never cascades (ON DELETE RESTRICT).

-- ------------------------------------------------------------------ skills
CREATE TABLE lms.skills (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  origin text NOT NULL DEFAULT 'tenant' CHECK (origin IN ('tenant', 'platform_default', 'package')),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT skills_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT skills_key_key UNIQUE (tenant_id, key)
);

-- target_kind: a question (not versioned), an assessment item (fallback for its questions without a tag), one criterion of a rubric
-- (target_id = the rubric, criterion_key = the criterion id inside it). The target is checked where the tag is written.
CREATE TABLE lms.skill_tags (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  skill_id uuid NOT NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('question', 'assessment_item', 'rubric_criterion')),
  target_id uuid NOT NULL,
  criterion_key text NOT NULL DEFAULT '' CHECK (length(criterion_key) <= 40),
  weight smallint NOT NULL CHECK (weight BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, skill_id, target_kind, target_id, criterion_key),
  CONSTRAINT skill_tags_criterion_ck CHECK ((target_kind = 'rubric_criterion') = (criterion_key <> '')),
  CONSTRAINT skill_tags_skill_fk FOREIGN KEY (tenant_id, skill_id) REFERENCES lms.skills (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX skill_tags_target_idx ON lms.skill_tags (tenant_id, target_kind, target_id);

-- ------------------------------------------------------------------ training programs
CREATE TABLE lms.training_programs (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9._-]{0,29}$'),
  title text NOT NULL CHECK (title = btrim(title) AND length(title) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  duration_weeks smallint NOT NULL DEFAULT 12 CHECK (duration_weeks BETWEEN 1 AND 520),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  -- { minLearningPercent, mandatoryItemIds[], practicalItemIds[], finalPassed, minFinalPercent }; validated by the API, read by program_evaluate
  completion_rules jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(completion_rules) = 'object'
    AND octet_length(completion_rules::text) <= 20000),
  -- [{ name, minPercent }] ascending; the highest level whose threshold the overall score reaches is the certificate level
  level_thresholds jsonb NOT NULL DEFAULT '[{"name":"Certified","minPercent":50},{"name":"Advanced","minPercent":70},{"name":"Excellence","minPercent":85}]'::jsonb
    CHECK (jsonb_typeof(level_thresholds) = 'array' AND jsonb_array_length(level_thresholds) BETWEEN 1 AND 6),
  final_item_id uuid,
  -- a second approval by JCS (a platform administrator) before a certificate of this program is issued
  require_platform_approval boolean NOT NULL DEFAULT false,
  -- whether the PUBLIC verification page may show the overall score (never the email, never per-skill scores)
  show_scores_in_verification boolean NOT NULL DEFAULT false,
  origin text NOT NULL DEFAULT 'tenant' CHECK (origin IN ('tenant', 'package')),
  package_code text,
  package_version integer,
  request_key uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT training_programs_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT training_programs_code_key UNIQUE (tenant_id, code),
  CONSTRAINT training_programs_request_key UNIQUE (tenant_id, request_key),
  CONSTRAINT training_programs_origin_ck CHECK ((origin = 'package') = (package_code IS NOT NULL AND package_version IS NOT NULL)),
  -- an item deleted from its offering (only possible while it has no progress) just stops being the final assessment
  CONSTRAINT training_programs_final_fk FOREIGN KEY (tenant_id, final_item_id)
    REFERENCES lms.content_items (tenant_id, id) ON DELETE SET NULL (final_item_id)
);

-- per-skill proficiency of a program: levels [{ name, minPercent }] and an optional completion minimum
CREATE TABLE lms.program_skills (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  levels jsonb NOT NULL DEFAULT '[{"name":"Beginner","minPercent":0},{"name":"Intermediate","minPercent":50},{"name":"Proficient","minPercent":75}]'::jsonb
    CHECK (jsonb_typeof(levels) = 'array' AND jsonb_array_length(levels) BETWEEN 1 AND 8),
  min_percent numeric(5, 2) CHECK (min_percent BETWEEN 0 AND 100),
  PRIMARY KEY (tenant_id, program_id, skill_id),
  CONSTRAINT program_skills_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT program_skills_skill_fk FOREIGN KEY (tenant_id, skill_id)
    REFERENCES lms.skills (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE lms.training_stages (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  position smallint NOT NULL CHECK (position >= 1),
  title text NOT NULL CHECK (title = btrim(title) AND length(title) BETWEEN 1 AND 200),
  milestone_item_id uuid,
  CONSTRAINT training_stages_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT training_stages_position_key UNIQUE (tenant_id, program_id, position) DEFERRABLE INITIALLY IMMEDIATE,
  CONSTRAINT training_stages_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT training_stages_milestone_fk FOREIGN KEY (tenant_id, milestone_item_id)
    REFERENCES lms.content_items (tenant_id, id) ON DELETE SET NULL (milestone_item_id)
);

-- program_id is repeated so "every offering of a program" is one index range
CREATE TABLE lms.stage_offerings (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  stage_id uuid NOT NULL,
  offering_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, stage_id, offering_id),
  -- one offering belongs to a program once (its progress counts once)
  CONSTRAINT stage_offerings_program_offering_key UNIQUE (tenant_id, program_id, offering_id),
  CONSTRAINT stage_offerings_stage_fk FOREIGN KEY (tenant_id, stage_id)
    REFERENCES lms.training_stages (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT stage_offerings_offering_fk FOREIGN KEY (tenant_id, offering_id)
    REFERENCES lms.course_offerings (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX stage_offerings_offering_idx ON lms.stage_offerings (tenant_id, offering_id);

-- ------------------------------------------------------------------ batches
CREATE TABLE lms.training_batches (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 120),
  start_date date NOT NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'running', 'closed')),
  request_key uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT training_batches_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT training_batches_program_id_key UNIQUE (tenant_id, program_id, id),
  CONSTRAINT training_batches_name_key UNIQUE (tenant_id, program_id, name),
  CONSTRAINT training_batches_request_key UNIQUE (tenant_id, request_key),
  CONSTRAINT training_batches_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX training_batches_list_idx ON lms.training_batches (tenant_id, program_id, id);

CREATE TABLE lms.batch_learners (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  batch_id uuid NOT NULL,
  program_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  PRIMARY KEY (tenant_id, batch_id, membership_id),
  CONSTRAINT batch_learners_removed_ck CHECK ((status = 'removed') = (removed_at IS NOT NULL)),
  CONSTRAINT batch_learners_batch_fk FOREIGN KEY (tenant_id, program_id, batch_id)
    REFERENCES lms.training_batches (tenant_id, program_id, id) ON DELETE RESTRICT,
  -- academic history: never cascades from a membership
  CONSTRAINT batch_learners_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX batch_learners_member_idx ON lms.batch_learners (tenant_id, membership_id, program_id) WHERE status = 'active';
CREATE INDEX batch_learners_program_idx ON lms.batch_learners (tenant_id, program_id, membership_id) WHERE status = 'active';

CREATE TABLE lms.batch_trainers (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  batch_id uuid NOT NULL,
  program_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  participation lms.participation_type NOT NULL CHECK (participation IN ('instructor', 'assistant')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  PRIMARY KEY (tenant_id, batch_id, membership_id),
  CONSTRAINT batch_trainers_batch_fk FOREIGN KEY (tenant_id, program_id, batch_id)
    REFERENCES lms.training_batches (tenant_id, program_id, id) ON DELETE RESTRICT,
  CONSTRAINT batch_trainers_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX batch_trainers_program_idx ON lms.batch_trainers (tenant_id, program_id, membership_id) WHERE status = 'active';

-- ------------------------------------------------------------------ unlock rules
CREATE TABLE lms.unlock_rules (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  offering_id uuid NOT NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('module', 'item')),
  target_id uuid NOT NULL,
  rule_kind text NOT NULL CHECK (rule_kind IN ('after_complete', 'min_score', 'date')),
  ref_item_id uuid,
  min_percent numeric(5, 2) CHECK (min_percent BETWEEN 0 AND 100),
  unlock_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT unlock_rules_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT unlock_rules_shape_ck CHECK (
    CASE rule_kind
      WHEN 'after_complete' THEN ref_item_id IS NOT NULL AND min_percent IS NULL AND unlock_at IS NULL
      WHEN 'min_score' THEN ref_item_id IS NOT NULL AND min_percent IS NOT NULL AND unlock_at IS NULL
      ELSE ref_item_id IS NULL AND min_percent IS NULL AND unlock_at IS NOT NULL END),
  CONSTRAINT unlock_rules_offering_fk FOREIGN KEY (tenant_id, offering_id)
    REFERENCES lms.course_offerings (tenant_id, id) ON DELETE RESTRICT,
  -- a prerequisite deleted from the offering (no progress) takes its rules with it: they could never be met again
  CONSTRAINT unlock_rules_ref_fk FOREIGN KEY (tenant_id, ref_item_id)
    REFERENCES lms.content_items (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX unlock_rules_target_idx ON lms.unlock_rules (tenant_id, target_kind, target_id);
CREATE INDEX unlock_rules_offering_idx ON lms.unlock_rules (tenant_id, offering_id, id);
CREATE INDEX unlock_rules_ref_idx ON lms.unlock_rules (tenant_id, ref_item_id) WHERE ref_item_id IS NOT NULL;

-- an administrator's override for ONE learner and ONE target; the reason is mandatory, a revoked override stays
CREATE TABLE lms.unlock_overrides (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  offering_id uuid NOT NULL,
  participant_id uuid NOT NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('module', 'item')),
  target_id uuid NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  granted_by uuid NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT unlock_overrides_participant_fk FOREIGN KEY (tenant_id, participant_id)
    REFERENCES lms.course_participants (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT unlock_overrides_offering_fk FOREIGN KEY (tenant_id, offering_id)
    REFERENCES lms.course_offerings (tenant_id, id) ON DELETE RESTRICT
);
-- at most one LIVE override per learner and target
CREATE UNIQUE INDEX unlock_overrides_live_key ON lms.unlock_overrides (tenant_id, participant_id, target_kind, target_id)
  WHERE revoked_at IS NULL;

-- ------------------------------------------------------------------ RLS and grants
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['skills', 'skill_tags', 'training_programs', 'program_skills', 'training_stages', 'stage_offerings',
                           'training_batches', 'batch_learners', 'batch_trainers', 'unlock_rules', 'unlock_overrides']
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

GRANT SELECT, INSERT ON lms.skills, lms.training_programs, lms.training_batches TO lms_app;
GRANT UPDATE (name, description, archived_at) ON lms.skills TO lms_app;
GRANT UPDATE (title, description, duration_weeks, status, completion_rules, level_thresholds, final_item_id,
              require_platform_approval, show_scores_in_verification, updated_at) ON lms.training_programs TO lms_app;
GRANT UPDATE (name, start_date, status, updated_at) ON lms.training_batches TO lms_app;
GRANT SELECT, INSERT, DELETE ON lms.skill_tags, lms.program_skills, lms.stage_offerings TO lms_app;
GRANT UPDATE (weight) ON lms.skill_tags TO lms_app;
GRANT UPDATE (levels, min_percent) ON lms.program_skills TO lms_app;
GRANT SELECT, INSERT, DELETE ON lms.training_stages TO lms_app;
GRANT UPDATE (position, title, milestone_item_id) ON lms.training_stages TO lms_app;
GRANT SELECT, INSERT ON lms.batch_learners, lms.batch_trainers TO lms_app;
GRANT UPDATE (status, removed_at, enrolled_at) ON lms.batch_learners TO lms_app;
GRANT UPDATE (status, participation) ON lms.batch_trainers TO lms_app;
GRANT SELECT, INSERT, DELETE ON lms.unlock_rules TO lms_app;
GRANT SELECT, INSERT ON lms.unlock_overrides TO lms_app;
GRANT UPDATE (revoked_at) ON lms.unlock_overrides TO lms_app;

-- ------------------------------------------------------------------ the platform default skill set
-- Copied into a college on request; the platform's list lives here, not in a table a college could read across tenants.
CREATE FUNCTION lms.default_skill_set()
RETURNS TABLE (key text, name text, description text)
LANGUAGE sql IMMUTABLE SET search_path = lms, pg_temp
AS $$
  VALUES ('communication', 'Communication', 'Speaking, writing and listening clearly at work'),
         ('quantitative_aptitude', 'Quantitative aptitude', 'Numbers, percentages, ratios and data interpretation'),
         ('logical_reasoning', 'Logical reasoning', 'Patterns, deduction and problem solving'),
         ('workplace_skills', 'Workplace skills', 'Teamwork, professionalism and time management'),
         ('interview_skills', 'Interview skills', 'Presenting yourself and answering well in interviews')
$$;
REVOKE ALL ON FUNCTION lms.default_skill_set() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.default_skill_set() TO lms_app;

-- ------------------------------------------------------------------ unlock: the ONE verdict
-- NULL = open; otherwise the rule that holds the target closed ('<kind>:<rule id>'). A live override for the learner on the item or its
-- module opens THAT target's rules. The after-complete prerequisite is the learner's own item_progress; min_score uses the best fully
-- graded attempt (exact: score x 100 >= min_percent x max; no division).
CREATE FUNCTION lms.unlock_blocked(p_tenant uuid, p_participant uuid, p_item uuid, p_module uuid, p_now timestamptz)
RETURNS text
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  SELECT r.rule_kind || ':' || r.id::text
    FROM lms.unlock_rules r
   WHERE r.tenant_id = p_tenant
     AND ((r.target_kind = 'item' AND r.target_id = p_item) OR (r.target_kind = 'module' AND r.target_id = p_module))
     AND NOT EXISTS (SELECT 1 FROM lms.unlock_overrides o
                      WHERE o.tenant_id = p_tenant AND o.participant_id = p_participant
                        AND o.target_kind = r.target_kind AND o.target_id = r.target_id AND o.revoked_at IS NULL)
     AND NOT (CASE r.rule_kind
       WHEN 'date' THEN p_now >= r.unlock_at
       WHEN 'after_complete' THEN EXISTS (
         SELECT 1 FROM lms.item_progress ip
          WHERE ip.tenant_id = p_tenant AND ip.participant_id = p_participant AND ip.item_id = r.ref_item_id
            AND ip.status = 'completed')
       ELSE EXISTS (
         SELECT 1 FROM lms.attempts a
          WHERE a.tenant_id = p_tenant AND a.participant_id = p_participant AND a.assessment_item_id = r.ref_item_id
            AND a.status = 'graded' AND a.max_score > 0 AND a.score * 100 >= r.min_percent * a.max_score)
     END)
   ORDER BY r.id
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION lms.unlock_blocked(uuid, uuid, uuid, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.unlock_blocked(uuid, uuid, uuid, uuid, timestamptz) TO lms_app;

-- The gate every learner call on an item goes through (0027), with the unlock verdict added as one more lookup. Same columns, same SET
-- clause, same grants (CREATE OR REPLACE keeps the ACL).
CREATE OR REPLACE FUNCTION lms.learner_item_access(p_tenant uuid, p_user uuid, p_offering uuid, p_item uuid)
RETURNS TABLE (participant_id uuid, offering_id uuid, kind text, completion text, video_asset_id uuid,
               duration_ms integer, threshold smallint)
LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT p.id, i.offering_id, i.kind, i.completion, i.video_asset_id, va.duration_ms, o.completion_threshold
    FROM lms.content_items i
    CROSS JOIN LATERAL (SELECT m.available_from FROM lms.content_modules m
                         WHERE m.tenant_id = i.tenant_id AND m.id = i.module_id
                           AND m.deleted_at IS NULL AND m.published OFFSET 0) m
    CROSS JOIN LATERAL (SELECT oo.completion_threshold FROM lms.course_offerings oo
                         WHERE oo.tenant_id = i.tenant_id AND oo.id = i.offering_id
                           AND oo.status = 'published' OFFSET 0) o
    CROSS JOIN LATERAL (SELECT tm.id FROM lms.tenant_memberships tm
                         WHERE tm.tenant_id = p_tenant AND tm.user_id = p_user
                           AND tm.status = 'active' OFFSET 0) tm
    CROSS JOIN LATERAL (SELECT pp.id FROM lms.course_participants pp
                         WHERE pp.tenant_id = p_tenant AND pp.offering_id = i.offering_id
                           AND pp.membership_id = tm.id
                           AND pp.participation = 'learner' AND pp.status = 'active' OFFSET 0) p
    LEFT JOIN LATERAL (SELECT v.duration_ms FROM lms.video_assets v
                        WHERE v.tenant_id = i.tenant_id AND v.id = i.video_asset_id
                          AND v.status = 'ready' OFFSET 0) va ON true
   WHERE i.tenant_id = p_tenant AND i.id = p_item AND i.offering_id = p_offering
     AND i.deleted_at IS NULL AND i.published
     AND coalesce(greatest(i.available_from, m.available_from), '-infinity'::timestamptz) <= now()
     AND lms.unlock_blocked(p_tenant, p.id, i.id, i.module_id, now()) IS NULL
$$;

-- ------------------------------------------------------------------ enrolment
-- Makes every member in `p_memberships` (NULL = all) of the program's ACTIVE batches a participant of every offering of the program:
-- learners as `learner`, trainers as their own participation. Idempotent. A participation that was removed comes back (the batch is an
-- explicit administrator act); an active one is left alone; a member who is not active / pending in the college gets nothing.
-- Runs with the caller's rights (row-level security), inside the caller's transaction. Returns the number of rows written.
CREATE FUNCTION lms.program_apply(p_tenant uuid, p_program uuid, p_memberships uuid[])
RETURNS integer
LANGUAGE plpgsql SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE n integer;
BEGIN
  WITH who AS (
    SELECT bl.membership_id, 'learner'::lms.participation_type AS participation
      FROM lms.batch_learners bl
     WHERE bl.tenant_id = p_tenant AND bl.program_id = p_program AND bl.status = 'active'
       AND (p_memberships IS NULL OR bl.membership_id = ANY (p_memberships))
    UNION
    SELECT bt.membership_id, bt.participation
      FROM lms.batch_trainers bt
     WHERE bt.tenant_id = p_tenant AND bt.program_id = p_program AND bt.status = 'active'
       AND (p_memberships IS NULL OR bt.membership_id = ANY (p_memberships))
  ), eligible AS (
    SELECT w.* FROM who w
     WHERE EXISTS (SELECT 1 FROM lms.tenant_memberships tm
                    WHERE tm.tenant_id = p_tenant AND tm.id = w.membership_id AND tm.status IN ('active', 'pending'))
  ), offs AS (
    SELECT so.offering_id FROM lms.stage_offerings so WHERE so.tenant_id = p_tenant AND so.program_id = p_program
  ), ins AS (
    INSERT INTO lms.course_participants (id, tenant_id, offering_id, membership_id, participation, source)
    SELECT lms.uuid_v7(), p_tenant, o.offering_id, e.membership_id, e.participation, 'manual'
      FROM eligible e CROSS JOIN offs o
    ON CONFLICT (tenant_id, offering_id, membership_id) DO UPDATE
       SET status = 'active', removed_reason = NULL, source = 'manual', source_section_id = NULL, updated_at = now()
     WHERE lms.course_participants.status = 'removed'
       AND lms.course_participants.participation = EXCLUDED.participation
    RETURNING 1)
  SELECT count(*) INTO n FROM ins;
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION lms.program_apply(uuid, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.program_apply(uuid, uuid, uuid[]) TO lms_app;

-- Removes a learner from a batch and closes their participations in offerings no other active batch of theirs needs.
CREATE FUNCTION lms.batch_learner_remove(p_tenant uuid, p_batch uuid, p_membership uuid)
RETURNS jsonb
LANGUAGE plpgsql SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE prog uuid; closed integer;
BEGIN
  UPDATE lms.batch_learners SET status = 'removed', removed_at = now()
   WHERE tenant_id = p_tenant AND batch_id = p_batch AND membership_id = p_membership AND status = 'active'
  RETURNING program_id INTO prog;
  IF prog IS NULL THEN RETURN NULL; END IF;
  WITH closing AS (
    UPDATE lms.course_participants cp SET status = 'removed', removed_reason = 'manual', updated_at = now()
     WHERE cp.tenant_id = p_tenant AND cp.membership_id = p_membership AND cp.participation = 'learner' AND cp.status = 'active'
       AND cp.source = 'manual'
       AND EXISTS (SELECT 1 FROM lms.stage_offerings so WHERE so.tenant_id = p_tenant AND so.program_id = prog AND so.offering_id = cp.offering_id)
       AND NOT EXISTS (SELECT 1 FROM lms.batch_learners bl
                         JOIN lms.stage_offerings so2 ON so2.tenant_id = bl.tenant_id AND so2.program_id = bl.program_id
                        WHERE bl.tenant_id = p_tenant AND bl.membership_id = p_membership AND bl.status = 'active'
                          AND so2.offering_id = cp.offering_id)
    RETURNING 1)
  SELECT count(*) INTO closed FROM closing;
  RETURN jsonb_build_object('programId', prog, 'participationsClosed', closed);
END
$$;
REVOKE ALL ON FUNCTION lms.batch_learner_remove(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.batch_learner_remove(uuid, uuid, uuid) TO lms_app;

-- ------------------------------------------------------------------ unlock rules: no cycles
-- Would a new rule "target needs ref" close a cycle? The items a target stands for: the item itself, or every live item of the module.
-- A cycle exists when `ref` already (transitively) depends on any of them. The caller holds the offering's advisory lock.
CREATE FUNCTION lms.unlock_would_cycle(p_tenant uuid, p_offering uuid, p_target_kind text, p_target uuid, p_ref uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  WITH RECURSIVE tgt AS (
    SELECT i.id FROM lms.content_items i
     WHERE i.tenant_id = p_tenant AND i.offering_id = p_offering AND i.deleted_at IS NULL
       AND ((p_target_kind = 'item' AND i.id = p_target) OR (p_target_kind = 'module' AND i.module_id = p_target))
  ), reach(id) AS (
    SELECT p_ref
    UNION
    SELECT r.ref_item_id
      FROM reach x
      JOIN lms.content_items xi ON xi.tenant_id = p_tenant AND xi.id = x.id
      JOIN lms.unlock_rules r ON r.tenant_id = p_tenant AND r.offering_id = p_offering AND r.ref_item_id IS NOT NULL
       AND ((r.target_kind = 'item' AND r.target_id = xi.id) OR (r.target_kind = 'module' AND r.target_id = xi.module_id))
  )
  SELECT EXISTS (SELECT 1 FROM reach JOIN tgt ON tgt.id = reach.id)
$$;
REVOKE ALL ON FUNCTION lms.unlock_would_cycle(uuid, uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.unlock_would_cycle(uuid, uuid, text, uuid, uuid) TO lms_app;
