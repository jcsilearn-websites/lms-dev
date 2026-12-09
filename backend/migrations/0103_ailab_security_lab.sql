-- Step 16 part 4: the Security Lab (Cyber Security & Ethical Hacking), docs/adr/0035-security-lab.md.
--
-- Everything is simulated and offline: the lab never scans, probes or runs anything. Tenant-owned tables with RLS enabled AND forced, composite
-- foreign keys, least-privilege grants. Part 3's tables are untouched (separate tables, same attempt-cap pattern).
--   ailab_security_acks       the rules of engagement a member accepted (a versioned text; every security route needs the CURRENT version)
--   ailab_security_challenges the college's challenge rows (kind: logs | code_review | flags | phishing; the content lives in CODE)
--   ailab_security_attempts   immutable attempts; ailab_security_attempt_counters the atomic cap (INSERT .. ON CONFLICT DO UPDATE .. WHERE used < cap)
--   ailab_flag_guesses        per puzzle: wrong guesses, the lock, the solve; the flag itself is never stored (recomputed from the secret)

CREATE TABLE lms.ailab_security_acks (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  membership_id uuid NOT NULL,
  rules_version integer NOT NULL CHECK (rules_version >= 1),
  accepted_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, membership_id, rules_version),
  CONSTRAINT ailab_security_acks_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE lms.ailab_security_challenges (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  key text NOT NULL CHECK (key ~ '^[a-z0-9-]{3,60}$'),
  kind text NOT NULL CHECK (kind IN ('logs', 'code_review', 'flags', 'phishing')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  brief text NOT NULL DEFAULT '' CHECK (length(brief) <= 4000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  attempts_cap integer NOT NULL DEFAULT 5 CHECK (attempts_cap BETWEEN 1 AND 50),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_security_challenges_key UNIQUE (tenant_id, key),
  CONSTRAINT ailab_security_challenges_by_fk FOREIGN KEY (tenant_id, created_by)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);

-- an attempt is history: immutable (the app has no UPDATE and no DELETE). answers = {answerId: text}; results = [{id, correct}]
CREATE TABLE lms.ailab_security_attempts (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  challenge_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  request_key text NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_-]{8,64}$'),
  answers jsonb NOT NULL CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) <= 8192),
  results jsonb NOT NULL CHECK (jsonb_typeof(results) = 'array' AND pg_column_size(results) <= 4096),
  correct integer NOT NULL CHECK (correct >= 0),
  total integer NOT NULL CHECK (total >= 1 AND total <= 50 AND correct <= total),
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  definition_version integer NOT NULL CHECK (definition_version >= 1),
  seed_version integer NOT NULL CHECK (seed_version >= 1),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_security_attempts_challenge_fk FOREIGN KEY (tenant_id, challenge_id)
    REFERENCES lms.ailab_security_challenges (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_security_attempts_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_security_attempts_key UNIQUE (tenant_id, membership_id, request_key)
);
CREATE INDEX ailab_security_attempts_mine_idx ON lms.ailab_security_attempts (tenant_id, challenge_id, membership_id, created_at DESC, id DESC);

CREATE TABLE lms.ailab_security_attempt_counters (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  challenge_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  used integer NOT NULL CHECK (used >= 0),
  PRIMARY KEY (tenant_id, challenge_id, membership_id),
  CONSTRAINT ailab_security_counters_challenge_fk FOREIGN KEY (tenant_id, challenge_id)
    REFERENCES lms.ailab_security_challenges (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_security_counters_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE lms.ailab_flag_guesses (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  challenge_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  puzzle_id text NOT NULL CHECK (puzzle_id ~ '^[a-z0-9_]{1,20}$'),
  wrong_count integer NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  locked_until timestamptz,
  solved_at timestamptz,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, challenge_id, membership_id, puzzle_id),
  CONSTRAINT ailab_flag_guesses_challenge_fk FOREIGN KEY (tenant_id, challenge_id)
    REFERENCES lms.ailab_security_challenges (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_flag_guesses_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);

-- ------------------------------------------------------------------ RLS and grants
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ailab_security_acks', 'ailab_security_challenges', 'ailab_security_attempts', 'ailab_security_attempt_counters', 'ailab_flag_guesses'] LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))', t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
GRANT SELECT, INSERT ON lms.ailab_security_acks, lms.ailab_security_challenges, lms.ailab_security_attempts,
                        lms.ailab_security_attempt_counters, lms.ailab_flag_guesses TO lms_app;
GRANT UPDATE (title, brief, status, attempts_cap, updated_at) ON lms.ailab_security_challenges TO lms_app;
GRANT UPDATE (used) ON lms.ailab_security_attempt_counters TO lms_app;
GRANT UPDATE (wrong_count, locked_until, solved_at, updated_at) ON lms.ailab_flag_guesses TO lms_app;

-- ------------------------------------------------------------------ the person's export (three more keys) and the erasure (step 15)
CREATE TEMP TABLE _erase_before ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS sig,
       (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
       coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'lms' AND p.proname IN ('privacy_erase_core', 'privacy_export_collect_ailab');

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
             JOIN lms.ailab_prompt_challenges c ON c.tenant_id = r.tenant_id AND c.id = r.challenge_id),
    'aiLabDataAttempts', (SELECT coalesce(jsonb_agg(jsonb_build_object('challenge', c.title, 'answers', a.answers::text, 'correct', a.correct,
                                                        'of', a.total, 'score', a.score, 'at', a.created_at) ORDER BY a.created_at, a.id), '[]'::jsonb)
             FROM (SELECT * FROM lms.ailab_data_attempts a0 WHERE a0.tenant_id = p_tenant AND a0.membership_id = v_member
                    ORDER BY a0.created_at, a0.id LIMIT 5000) a
             JOIN lms.ailab_data_challenges c ON c.tenant_id = a.tenant_id AND c.id = a.challenge_id),
    'aiLabProjectChecks', (SELECT coalesce(jsonb_agg(jsonb_build_object('format', p.format_detected, 'score', p.score, 'fileSha256', p.file_sha256,
                                                        'report', p.report::text, 'at', p.created_at) ORDER BY p.created_at, p.id), '[]'::jsonb)
             FROM (SELECT * FROM lms.ailab_project_checks p0 WHERE p0.tenant_id = p_tenant AND p0.membership_id = v_member
                    ORDER BY p0.created_at, p0.id LIMIT 5000) p),
    'aiLabSecurityAttempts', (SELECT coalesce(jsonb_agg(jsonb_build_object('challenge', c.title, 'answers', a.answers::text, 'correct', a.correct,
                                                        'of', a.total, 'score', a.score, 'at', a.created_at) ORDER BY a.created_at, a.id), '[]'::jsonb)
             FROM (SELECT * FROM lms.ailab_security_attempts a0 WHERE a0.tenant_id = p_tenant AND a0.membership_id = v_member
                    ORDER BY a0.created_at, a0.id LIMIT 5000) a
             JOIN lms.ailab_security_challenges c ON c.tenant_id = a.tenant_id AND c.id = a.challenge_id),
    'aiLabFlagGuesses', (SELECT coalesce(jsonb_agg(jsonb_build_object('challenge', c.title, 'puzzle', g.puzzle_id, 'wrongGuesses', g.wrong_count,
                                                        'lockedUntil', g.locked_until, 'solvedAt', g.solved_at) ORDER BY g.updated_at, g.puzzle_id), '[]'::jsonb)
             FROM lms.ailab_flag_guesses g JOIN lms.ailab_security_challenges c ON c.tenant_id = g.tenant_id AND c.id = g.challenge_id
            WHERE g.tenant_id = p_tenant AND g.membership_id = v_member),
    'aiLabSecurityRules', (SELECT coalesce(jsonb_agg(jsonb_build_object('version', k.rules_version, 'at', k.accepted_at) ORDER BY k.accepted_at), '[]'::jsonb)
             FROM lms.ailab_security_acks k WHERE k.tenant_id = p_tenant AND k.membership_id = v_member));
END
$$;
REVOKE ALL ON FUNCTION lms.privacy_export_collect_ailab(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.privacy_export_collect_ailab(uuid, uuid) TO lms_app;

DO $mig$
DECLARE
  src text;
  mark text := '  RETURN v_out;';
  step text := $step$  -- 15 (step 16 part 4) the Security Lab: attempts, counters, flag guesses and the rules a person accepted.
  DELETE FROM lms.ailab_security_attempts WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  DELETE FROM lms.ailab_security_attempt_counters WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  v_out := v_out || jsonb_build_object('aiLabSecurityAttemptsErased', n);
  DELETE FROM lms.ailab_flag_guesses WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('aiLabFlagGuessesErased', n);
  DELETE FROM lms.ailab_security_acks WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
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
  IF bad IS NOT NULL OR (SELECT count(*) FROM _erase_before) <> 2 THEN
    RAISE EXCEPTION 'a replaced function lost a setting or a grant: %', coalesce(bad, 'a function was not found');
  END IF;
END
$$;
