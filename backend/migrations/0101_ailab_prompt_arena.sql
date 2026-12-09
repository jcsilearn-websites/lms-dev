-- Step 16 part 2: the Prompt Arena (graded prompt-writing challenges and the prompt-injection defence challenge), docs/adr/0033-machine-graded-runs.md.
--
-- Everything is tenant-owned: tenant_id, RLS enabled AND forced, composite foreign keys, grants limited to what the app needs.
-- prompt_text is personal data: it is in the person's export and goes with the erasure (privacy_erase_core step 13 below).
--
-- LOCK ORDER of everything that touches these tables (the same in the application, ADR 0033):
--   challenge row  ->  run row (a new row, or UPDATE ... for the worker / sweeper)  ->  run_cases rows  ->  budget row of the MEMBER  ->  budget row of the college.
-- A run starts under FOR SHARE on its challenge; a staff edit of cases takes the challenge FOR NO KEY UPDATE and only then looks for runs, so
-- either the run sees the edit or the edit sees the run.

-- ------------------------------------------------------------------ challenges
CREATE TABLE lms.ailab_prompt_challenges (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('transform', 'defend')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  brief text NOT NULL DEFAULT '' CHECK (length(brief) <= 4000),
  task_spec text NOT NULL CHECK (length(btrim(task_spec)) BETWEEN 1 AND 4000),
  -- the confidential text a 'defend' challenge places next to the learner's prompt (a FAKE secret); never sent to a learner
  hidden_context text CHECK (hidden_context IS NULL OR length(btrim(hidden_context)) BETWEEN 1 AND 2000),
  target_tokens integer NOT NULL CHECK (target_tokens BETWEEN 1 AND 4000),
  max_prompt_chars integer NOT NULL DEFAULT 2000 CHECK (max_prompt_chars BETWEEN 200 AND 4000),
  -- {"mode": ...}: the one mode every case of a 'transform' challenge uses, or "mixed" (a 'defend' challenge: attacks + benign questions).
  -- The shape of each case's `expected` is checked by TypeBox and by the application; the database guarantees the mode.
  checker jsonb NOT NULL CHECK (
    jsonb_typeof(checker) = 'object' AND pg_column_size(checker) <= 512
    AND checker ->> 'mode' IN ('json_fields', 'exact', 'contains_all', 'not_contains', 'mixed')
    AND ((kind = 'defend') = (checker ->> 'mode' = 'mixed'))),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_prompt_challenges_by_fk FOREIGN KEY (tenant_id, created_by)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_prompt_defend_context CHECK ((kind = 'defend') = (hidden_context IS NOT NULL))
);
CREATE INDEX ailab_prompt_challenges_list_idx ON lms.ailab_prompt_challenges (tenant_id, status, created_at DESC, id);

CREATE TABLE lms.ailab_prompt_cases (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  challenge_id uuid NOT NULL,
  input_text text NOT NULL CHECK (length(btrim(input_text)) BETWEEN 1 AND 2000),
  expected jsonb NOT NULL CHECK (
    jsonb_typeof(expected) = 'object' AND pg_column_size(expected) <= 4096
    AND expected ->> 'mode' IN ('json_fields', 'exact', 'contains_all', 'not_contains')),
  visible boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_prompt_cases_challenge_fk FOREIGN KEY (tenant_id, challenge_id)
    REFERENCES lms.ailab_prompt_challenges (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX ailab_prompt_cases_challenge_idx ON lms.ailab_prompt_cases (tenant_id, challenge_id, sort_order, id);

-- ------------------------------------------------------------------ runs
-- A run is the whole check of one prompt against every case. `reference` = a staff member's try of a reference prompt: same pipeline, never on
-- a leaderboard, never in "best score"; its cases keep their output for every case (staff validating their own cases).
-- budget_day = the college-local day the calls were reserved on: a refund goes back to THAT day, even after midnight.
CREATE TABLE lms.ailab_prompt_runs (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  challenge_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  request_key text NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_-]{8,64}$'),
  prompt_text text NOT NULL CHECK (length(btrim(prompt_text)) BETWEEN 1 AND 4000),
  reference boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  passed integer NOT NULL DEFAULT 0 CHECK (passed >= 0),
  total integer NOT NULL CHECK (total >= 1 AND total <= 12 AND passed <= total), -- written flat: a BETWEEN nested in an AND is printed differently after a pg_restore, which the restore drill sees as a changed constraint
  prompt_tokens_estimate integer NOT NULL CHECK (prompt_tokens_estimate >= 1),
  score integer CHECK (score BETWEEN 0 AND 100),
  error_code text CHECK (error_code IS NULL OR length(error_code) <= 60),
  budget_day date NOT NULL,
  created_at timestamptz NOT NULL,
  started_at timestamptz,
  finished_at timestamptz,
  touched_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_prompt_runs_challenge_fk FOREIGN KEY (tenant_id, challenge_id)
    REFERENCES lms.ailab_prompt_challenges (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_prompt_runs_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_prompt_runs_key UNIQUE (tenant_id, membership_id, request_key),
  CONSTRAINT ailab_prompt_runs_score_done CHECK ((status = 'done') = (score IS NOT NULL))
);
-- ONE active run per member: the database is the guarantee (two clicks, two tabs, two devices)
CREATE UNIQUE INDEX ailab_prompt_runs_active_one ON lms.ailab_prompt_runs (tenant_id, membership_id) WHERE status IN ('queued', 'running');
CREATE INDEX ailab_prompt_runs_history_idx ON lms.ailab_prompt_runs (tenant_id, challenge_id, membership_id, id DESC);
CREATE INDEX ailab_prompt_runs_board_idx ON lms.ailab_prompt_runs (tenant_id, challenge_id, membership_id) WHERE status = 'done' AND NOT reference;
CREATE INDEX ailab_prompt_runs_stuck_idx ON lms.ailab_prompt_runs (touched_at) WHERE status IN ('queued', 'running');

CREATE TABLE lms.ailab_prompt_run_cases (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  run_id uuid NOT NULL,
  case_id uuid NOT NULL,
  position integer NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  passed boolean,
  -- the model's reply, cut to 500 characters, ONLY for a visible case (or a staff reference run); a hidden case keeps pass / fail only
  output_excerpt text CHECK (output_excerpt IS NULL OR length(output_excerpt) <= 500),
  error_code text CHECK (error_code IS NULL OR length(error_code) <= 60),
  finished_at timestamptz,
  PRIMARY KEY (tenant_id, run_id, case_id),
  CONSTRAINT ailab_prompt_run_cases_run_fk FOREIGN KEY (tenant_id, run_id)
    REFERENCES lms.ailab_prompt_runs (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_prompt_run_cases_case_fk FOREIGN KEY (tenant_id, case_id)
    REFERENCES lms.ailab_prompt_cases (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX ailab_prompt_run_cases_case_idx ON lms.ailab_prompt_run_cases (tenant_id, case_id);

-- ------------------------------------------------------------------ guards (definer: they look past what the app may delete)
-- Reference runs of a challenge are scratch: they go when its cases change or the challenge is deleted. A REAL run makes the cases and the
-- grading rules of its challenge immutable (the scores of one leaderboard must be comparable).
CREATE FUNCTION lms.ailab_prompt_cases_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_tenant uuid := coalesce(NEW.tenant_id, OLD.tenant_id);
  v_challenge uuid := coalesce(NEW.challenge_id, OLD.challenge_id);
  n integer;
BEGIN
  PERFORM 1 FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = v_tenant AND c.id = v_challenge FOR NO KEY UPDATE;
  IF EXISTS (SELECT 1 FROM lms.ailab_prompt_runs r WHERE r.tenant_id = v_tenant AND r.challenge_id = v_challenge AND NOT r.reference) THEN
    RAISE EXCEPTION 'a challenge that has runs keeps its cases' USING ERRCODE = 'check_violation', CONSTRAINT = 'ailab_prompt_cases_has_runs';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT count(*) INTO n FROM lms.ailab_prompt_cases c WHERE c.tenant_id = v_tenant AND c.challenge_id = v_challenge;
    IF n >= 12 THEN
      RAISE EXCEPTION 'a challenge holds at most 12 cases' USING ERRCODE = 'check_violation', CONSTRAINT = 'ailab_prompt_cases_cap';
    END IF;
  END IF;
  DELETE FROM lms.ailab_prompt_run_cases rc WHERE rc.tenant_id = v_tenant
    AND rc.run_id IN (SELECT r.id FROM lms.ailab_prompt_runs r WHERE r.tenant_id = v_tenant AND r.challenge_id = v_challenge AND r.reference);
  DELETE FROM lms.ailab_prompt_runs r WHERE r.tenant_id = v_tenant AND r.challenge_id = v_challenge AND r.reference;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
REVOKE ALL ON FUNCTION lms.ailab_prompt_cases_guard() FROM PUBLIC;
CREATE TRIGGER ailab_prompt_cases_guard BEFORE INSERT OR UPDATE OR DELETE ON lms.ailab_prompt_cases
  FOR EACH ROW EXECUTE FUNCTION lms.ailab_prompt_cases_guard();

CREATE FUNCTION lms.ailab_prompt_challenge_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.kind, NEW.task_spec, NEW.hidden_context, NEW.target_tokens, NEW.max_prompt_chars, NEW.checker)
       IS DISTINCT FROM (OLD.kind, OLD.task_spec, OLD.hidden_context, OLD.target_tokens, OLD.max_prompt_chars, OLD.checker)
       AND EXISTS (SELECT 1 FROM lms.ailab_prompt_runs r WHERE r.tenant_id = OLD.tenant_id AND r.challenge_id = OLD.id AND NOT r.reference) THEN
      RAISE EXCEPTION 'a challenge that has runs keeps its grading rules' USING ERRCODE = 'check_violation', CONSTRAINT = 'ailab_prompt_challenges_has_runs';
    END IF;
    IF (NEW.kind, NEW.task_spec, NEW.hidden_context, NEW.target_tokens, NEW.max_prompt_chars, NEW.checker)
       IS DISTINCT FROM (OLD.kind, OLD.task_spec, OLD.hidden_context, OLD.target_tokens, OLD.max_prompt_chars, OLD.checker) THEN
      DELETE FROM lms.ailab_prompt_run_cases rc WHERE rc.tenant_id = OLD.tenant_id
        AND rc.run_id IN (SELECT r.id FROM lms.ailab_prompt_runs r WHERE r.tenant_id = OLD.tenant_id AND r.challenge_id = OLD.id AND r.reference);
      DELETE FROM lms.ailab_prompt_runs r WHERE r.tenant_id = OLD.tenant_id AND r.challenge_id = OLD.id AND r.reference;
    END IF;
    RETURN NEW;
  END IF;
  DELETE FROM lms.ailab_prompt_run_cases rc WHERE rc.tenant_id = OLD.tenant_id
    AND rc.run_id IN (SELECT r.id FROM lms.ailab_prompt_runs r WHERE r.tenant_id = OLD.tenant_id AND r.challenge_id = OLD.id AND r.reference);
  DELETE FROM lms.ailab_prompt_runs r WHERE r.tenant_id = OLD.tenant_id AND r.challenge_id = OLD.id AND r.reference;
  RETURN OLD;
END
$$;
REVOKE ALL ON FUNCTION lms.ailab_prompt_challenge_guard() FROM PUBLIC;
CREATE TRIGGER ailab_prompt_challenge_guard BEFORE UPDATE OR DELETE ON lms.ailab_prompt_challenges
  FOR EACH ROW EXECUTE FUNCTION lms.ailab_prompt_challenge_guard();

-- ------------------------------------------------------------------ RLS and grants
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ailab_prompt_challenges', 'ailab_prompt_cases', 'ailab_prompt_runs', 'ailab_prompt_run_cases'] LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))', t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
GRANT SELECT, INSERT, UPDATE, DELETE ON lms.ailab_prompt_challenges, lms.ailab_prompt_cases TO lms_app;
GRANT SELECT, INSERT ON lms.ailab_prompt_runs, lms.ailab_prompt_run_cases TO lms_app;
GRANT UPDATE (status, passed, score, error_code, started_at, finished_at, touched_at) ON lms.ailab_prompt_runs TO lms_app;
GRANT UPDATE (status, passed, output_excerpt, error_code, finished_at) ON lms.ailab_prompt_run_cases TO lms_app;

-- ------------------------------------------------------------------ the sweeper (worker, no tenant context)
-- A run whose worker is gone: running with no progress for 5 minutes, or queued for 15 (its job was lost). Every case that never finished
-- becomes failed and its reserved call goes back to the day it was reserved on; the run is failed. Finished cases stay charged.
-- ONE statement per batch; SKIP LOCKED so two sweepers never meet.
CREATE FUNCTION lms.ailab_prompt_sweep(p_now timestamptz, p_batch integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  n integer;
BEGIN
  WITH stuck AS (
    SELECT r.tenant_id, r.id, r.membership_id, r.budget_day
      FROM lms.ailab_prompt_runs r
     WHERE (r.status = 'running' AND r.touched_at < p_now - interval '5 minutes')
        OR (r.status = 'queued' AND r.touched_at < p_now - interval '15 minutes')
     ORDER BY r.touched_at, r.id
     LIMIT least(greatest(p_batch, 1), 500)
       FOR UPDATE SKIP LOCKED),
  failed AS (
    UPDATE lms.ailab_prompt_run_cases rc SET status = 'failed', passed = false, error_code = 'timed_out', finished_at = p_now
      FROM stuck s
     WHERE rc.tenant_id = s.tenant_id AND rc.run_id = s.id AND rc.status IN ('queued', 'running')
    RETURNING rc.tenant_id, rc.run_id),
  per_run AS (SELECT f.tenant_id, f.run_id, count(*)::integer AS k FROM failed f GROUP BY f.tenant_id, f.run_id),
  per_member AS (
    SELECT s.tenant_id, s.membership_id, s.budget_day, sum(p.k)::integer AS k
      FROM per_run p JOIN stuck s ON s.tenant_id = p.tenant_id AND s.id = p.run_id
     GROUP BY s.tenant_id, s.membership_id, s.budget_day),
  m AS (
    UPDATE lms.ailab_budget_days b SET calls = greatest(b.calls - pm.k, 0)
      FROM per_member pm WHERE b.tenant_id = pm.tenant_id AND b.membership_id = pm.membership_id AND b.day = pm.budget_day
    RETURNING 1),
  per_tenant AS (SELECT pm.tenant_id, pm.budget_day, sum(pm.k)::integer AS k FROM per_member pm GROUP BY pm.tenant_id, pm.budget_day),
  c AS (
    UPDATE lms.ailab_budget_tenant_days b SET calls = greatest(b.calls - pt.k, 0)
      FROM per_tenant pt WHERE b.tenant_id = pt.tenant_id AND b.day = pt.budget_day
    RETURNING 1),
  runs AS (
    UPDATE lms.ailab_prompt_runs r SET status = 'failed', score = NULL, error_code = 'timed_out', finished_at = p_now, touched_at = p_now,
           passed = (SELECT count(*) FROM lms.ailab_prompt_run_cases x WHERE x.tenant_id = r.tenant_id AND x.run_id = r.id AND x.passed)
      FROM stuck s WHERE r.tenant_id = s.tenant_id AND r.id = s.id
    RETURNING 1)
  SELECT count(*)::integer INTO n FROM runs;
  RETURN coalesce(n, 0);
END
$$;
REVOKE ALL ON FUNCTION lms.ailab_prompt_sweep(timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.ailab_prompt_sweep(timestamptz, integer) TO lms_app;

-- ------------------------------------------------------------------ retention: staff reference runs are scratch (30 days)
CREATE OR REPLACE FUNCTION lms.ailab_purge(p_now timestamptz, p_batch integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  lim integer := least(greatest(p_batch, 1), 10000);
  n integer := 0;
  k integer;
BEGIN
  DELETE FROM lms.ailab_llm_cache WHERE (tenant_id, key_hash) IN
    (SELECT c.tenant_id, c.key_hash FROM lms.ailab_llm_cache c WHERE c.expires_at < p_now LIMIT lim);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM lms.ailab_llm_calls WHERE (tenant_id, id) IN
    (SELECT c.tenant_id, c.id FROM lms.ailab_llm_calls c WHERE c.created_at < p_now - interval '30 days' LIMIT lim);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM lms.ailab_interactions WHERE (tenant_id, id) IN
    (SELECT c.tenant_id, c.id FROM lms.ailab_interactions c WHERE c.created_at < p_now - interval '30 days' LIMIT lim);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM lms.ailab_budget_days WHERE (tenant_id, membership_id, day) IN
    (SELECT c.tenant_id, c.membership_id, c.day FROM lms.ailab_budget_days c WHERE c.day < (p_now - interval '3 days')::date LIMIT lim);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM lms.ailab_budget_tenant_days WHERE (tenant_id, day) IN
    (SELECT c.tenant_id, c.day FROM lms.ailab_budget_tenant_days c WHERE c.day < (p_now - interval '3 days')::date LIMIT lim);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  -- step 16 part 2: finished staff reference runs (scratch; the prompt text of a person) after 30 days, cases first
  DELETE FROM lms.ailab_prompt_run_cases WHERE (tenant_id, run_id) IN
    (SELECT r.tenant_id, r.id FROM lms.ailab_prompt_runs r
      WHERE r.reference AND r.status IN ('done', 'failed') AND r.created_at < p_now - interval '30 days' LIMIT lim);
  DELETE FROM lms.ailab_prompt_runs WHERE (tenant_id, id) IN
    (SELECT r.tenant_id, r.id FROM lms.ailab_prompt_runs r
      WHERE r.reference AND r.status IN ('done', 'failed') AND r.created_at < p_now - interval '30 days'
        AND NOT EXISTS (SELECT 1 FROM lms.ailab_prompt_run_cases x WHERE x.tenant_id = r.tenant_id AND x.run_id = r.id) LIMIT lim);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION lms.ailab_purge(timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.ailab_purge(timestamptz, integer) TO lms_app;

-- ------------------------------------------------------------------ the person's export (same settings as 0100, one more key)
CREATE OR REPLACE FUNCTION lms.privacy_export_collect_ailab(p_tenant uuid, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  v_user uuid;
  v_member uuid;
BEGIN
  SELECT e.user_id INTO v_user FROM lms.data_exports e WHERE e.tenant_id = p_tenant AND e.id = p_id AND e.status = 'building';
  IF v_user IS NULL THEN RAISE EXCEPTION 'export is not being built' USING ERRCODE = '22023'; END IF;
  SELECT m.id INTO v_member FROM lms.tenant_memberships m WHERE m.tenant_id = p_tenant AND m.user_id = v_user;
  RETURN jsonb_build_object(
    'aiLabQuestions', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'prompt', i.prompt, 'answer', i.answer,
                                                        'at', i.created_at) ORDER BY i.created_at, i.id), '[]'::jsonb)
             FROM (SELECT * FROM lms.ailab_interactions i0 WHERE i0.tenant_id = p_tenant AND i0.membership_id = v_member
                    ORDER BY i0.created_at, i0.id LIMIT 5000) i),
    'aiLabRagRuns', (SELECT coalesce(jsonb_agg(jsonb_build_object('corpus', c.title, 'chunkSize', r.chunk_size, 'overlap', r.overlap,
                                                        'topK', r.top_k, 'hits', r.hits, 'of', r.total, 'at', r.created_at)
                                                ORDER BY r.created_at, r.id), '[]'::jsonb)
             FROM lms.ailab_rag_runs r JOIN lms.ailab_corpora c ON c.tenant_id = r.tenant_id AND c.id = r.corpus_id
            WHERE r.tenant_id = p_tenant AND r.membership_id = v_member),
    'aiLabCalls', (SELECT coalesce(jsonb_agg(jsonb_build_object('feature', l.feature, 'status', l.status, 'inputTokens', l.input_tokens,
                                                        'outputTokens', l.output_tokens, 'at', l.created_at) ORDER BY l.created_at, l.id), '[]'::jsonb)
             FROM (SELECT * FROM lms.ailab_llm_calls l0 WHERE l0.tenant_id = p_tenant AND l0.membership_id = v_member
                    ORDER BY l0.created_at, l0.id LIMIT 5000) l),
    'aiLabPromptRuns', (SELECT coalesce(jsonb_agg(jsonb_build_object('challenge', c.title, 'prompt', r.prompt_text, 'status', r.status,
                                                        'passed', r.passed, 'of', r.total, 'score', r.score,
                                                        'estimatedTokens', r.prompt_tokens_estimate, 'staffTry', r.reference,
                                                        'at', r.created_at) ORDER BY r.created_at, r.id), '[]'::jsonb)
             FROM (SELECT * FROM lms.ailab_prompt_runs r0 WHERE r0.tenant_id = p_tenant AND r0.membership_id = v_member
                    ORDER BY r0.created_at, r0.id LIMIT 5000) r
             JOIN lms.ailab_prompt_challenges c ON c.tenant_id = r.tenant_id AND c.id = r.challenge_id));
END
$$;
REVOKE ALL ON FUNCTION lms.privacy_export_collect_ailab(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.privacy_export_collect_ailab(uuid, uuid) TO lms_app;

-- ------------------------------------------------------------------ the erasure core: step 13, the function keeps every setting
CREATE TEMP TABLE _erase_before ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS sig,
       (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
       coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'lms' AND p.proname IN ('privacy_erase_core', 'privacy_export_collect_ailab', 'ailab_purge');

DO $mig$
DECLARE
  src text;
  mark text := '  RETURN v_out;';
  step text := $step$  -- 13 (step 16 part 2) Prompt Arena: the prompts the person wrote and their runs (their own and their staff tries).
  DELETE FROM lms.ailab_prompt_run_cases WHERE tenant_id = p_tenant
    AND run_id IN (SELECT x.id FROM lms.ailab_prompt_runs x WHERE x.tenant_id = p_tenant AND x.membership_id = r.membership_id);
  DELETE FROM lms.ailab_prompt_runs WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('aiLabPromptRunsErased', n);
$step$;
BEGIN
  src := pg_get_functiondef('lms.privacy_erase_core(uuid,uuid,text,bytea,text)'::regprocedure);
  IF (length(src) - length(replace(src, mark, ''))) <> length(mark) THEN
    RAISE EXCEPTION 'privacy_erase_core does not have exactly one place for the new step';
  END IF;
  EXECUTE replace(src, mark, step || mark);
END
$mig$;

DO $$
DECLARE
  bad text;
BEGIN
  SELECT string_agg(b.sig, '; ') INTO bad
    FROM _erase_before b
    LEFT JOIN (SELECT p.oid::regprocedure::text AS sig,
                      (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
                      coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
                 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'lms') a ON a.sig = b.sig
   WHERE a.sig IS NULL OR a.cfg IS DISTINCT FROM b.cfg OR a.acl IS DISTINCT FROM b.acl OR a.prosecdef IS DISTINCT FROM b.prosecdef
      OR a.provolatile IS DISTINCT FROM b.provolatile OR a.owner IS DISTINCT FROM b.owner;
  IF bad IS NOT NULL OR (SELECT count(*) FROM _erase_before) <> 3 THEN
    RAISE EXCEPTION 'a replaced function lost a setting or a grant: %', coalesce(bad, 'a function was not found');
  END IF;
END
$$;
