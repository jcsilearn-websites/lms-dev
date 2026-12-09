-- Step 16 part 1: the AI Skills Lab. ONE module (ailab), four domains over four parts; this migration is the shared foundation
-- (the guarded LLM call's cache, daily budget, call log and monthly usage) and domain 1, the LLM Lab (RAG corpora, documents, gold
-- questions, runs). Reasoning: docs/adr/0032-ailab.md.
--
-- Everything is tenant-owned: tenant_id, RLS enabled AND forced, composite foreign keys. What a person wrote (a question, a prompt) is
-- personal data: it is kept only in ailab_interactions (30 days), is in the person's export and goes with the erasure.

-- ------------------------------------------------------------------ settings (tenant_settings key 'ailab')
CREATE FUNCTION lms.ailab_settings(p_tenant uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT '{"enabled":false,"dailyCallsPerMember":60,"dailyCallsPerTenant":3000}'::jsonb
         || coalesce((SELECT s.value FROM lms.tenant_settings s WHERE s.tenant_id = p_tenant AND s.key = 'ailab'), '{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION lms.ailab_settings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.ailab_settings(uuid) TO lms_app;

-- ------------------------------------------------------------------ shared: cache, budget, call log, monthly usage
-- The cache key is sha256(tenant, model, temperature, system, user) computed by the application; nothing is shared across colleges.
-- created_by lets the erasure delete what a person's questions produced (an answer can echo the question).
CREATE TABLE lms.ailab_llm_cache (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  model text NOT NULL,
  response text NOT NULL,
  input_tokens integer NOT NULL CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL CHECK (output_tokens >= 0),
  created_by uuid,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, key_hash),
  CONSTRAINT ailab_llm_cache_member_fk FOREIGN KEY (tenant_id, created_by)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX ailab_llm_cache_expiry_idx ON lms.ailab_llm_cache (expires_at);

-- calls reserved per member and college-local day, and per college and day. A reservation is ONE statement (budget.repository).
CREATE TABLE lms.ailab_budget_days (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  membership_id uuid NOT NULL,
  day date NOT NULL,
  calls integer NOT NULL CHECK (calls >= 0),
  PRIMARY KEY (tenant_id, membership_id, day),
  CONSTRAINT ailab_budget_days_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE TABLE lms.ailab_budget_tenant_days (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  day date NOT NULL,
  calls integer NOT NULL CHECK (calls >= 0),
  PRIMARY KEY (tenant_id, day)
);

-- one line per attempted call: NO prompt and NO answer text, ever
CREATE TABLE lms.ailab_llm_calls (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  membership_id uuid NOT NULL,
  feature text NOT NULL CHECK (feature IN ('rag_ask', 'sample', 'prompt', 'data', 'security')),
  status text NOT NULL CHECK (status IN ('ok', 'cache_hit', 'error', 'refused')),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  latency_ms integer NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_llm_calls_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX ailab_llm_calls_created_idx ON lms.ailab_llm_calls (created_at);
CREATE INDEX ailab_llm_calls_member_idx ON lms.ailab_llm_calls (tenant_id, membership_id, created_at DESC);

-- the monthly figure that the usage metering reads (the call log is purged after 30 days; this is not). Month = college-local month.
CREATE TABLE lms.ailab_usage_months (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  month date NOT NULL CHECK (date_trunc('month', month) = month),
  calls bigint NOT NULL DEFAULT 0 CHECK (calls >= 0),
  input_tokens bigint NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  PRIMARY KEY (tenant_id, month)
);

-- what a person asked and was answered (RAG "Try it", the sampling lab): personal data, 30 days, exported, erased
CREATE TABLE lms.ailab_interactions (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  membership_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('rag_ask', 'sample')),
  prompt text NOT NULL CHECK (length(prompt) <= 4000),
  answer text NOT NULL CHECK (length(answer) <= 20000),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_interactions_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX ailab_interactions_member_idx ON lms.ailab_interactions (tenant_id, membership_id, created_at DESC);
CREATE INDEX ailab_interactions_created_idx ON lms.ailab_interactions (created_at);

-- ------------------------------------------------------------------ domain 1: RAG
CREATE TABLE lms.ailab_corpora (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  -- raised by a trigger on every change of a document or a gold question: the index cache is keyed by it
  version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE lms.ailab_documents (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  corpus_id uuid NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (length(btrim(body)) >= 1 AND length(body) <= 50000),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_documents_corpus_fk FOREIGN KEY (tenant_id, corpus_id)
    REFERENCES lms.ailab_corpora (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX ailab_documents_corpus_idx ON lms.ailab_documents (tenant_id, corpus_id, position, id);
CREATE TABLE lms.ailab_gold_questions (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  corpus_id uuid NOT NULL,
  question text NOT NULL CHECK (length(btrim(question)) BETWEEN 1 AND 500),
  expected_snippet text NOT NULL CHECK (length(btrim(expected_snippet)) BETWEEN 1 AND 500),
  visible boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_gold_corpus_fk FOREIGN KEY (tenant_id, corpus_id)
    REFERENCES lms.ailab_corpora (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX ailab_gold_corpus_idx ON lms.ailab_gold_questions (tenant_id, corpus_id, position, id);
-- hits and total are exact integers; details is capped (per-question hit or miss by gold id, no text)
CREATE TABLE lms.ailab_rag_runs (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  corpus_id uuid NOT NULL,
  corpus_version integer NOT NULL,
  membership_id uuid NOT NULL,
  chunk_size integer NOT NULL CHECK (chunk_size BETWEEN 200 AND 1500),
  overlap integer NOT NULL CHECK (overlap >= 0 AND overlap <= 300 AND overlap < chunk_size),
  top_k integer NOT NULL CHECK (top_k BETWEEN 1 AND 10),
  hits integer NOT NULL CHECK (hits >= 0),
  total integer NOT NULL CHECK (total >= 0 AND hits <= total),
  details jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (pg_column_size(details) <= 8192),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT ailab_runs_corpus_fk FOREIGN KEY (tenant_id, corpus_id)
    REFERENCES lms.ailab_corpora (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ailab_runs_member_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX ailab_rag_runs_board_idx ON lms.ailab_rag_runs (tenant_id, corpus_id, membership_id);
CREATE INDEX ailab_rag_runs_member_idx ON lms.ailab_rag_runs (tenant_id, membership_id, created_at DESC);

-- a corpus holds at most 100 documents (the database is the guarantee: two admins adding the 100th at once serialise on the corpus
-- row), and every change of its documents or gold questions raises its version
CREATE FUNCTION lms.ailab_corpus_touch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_tenant uuid := coalesce(NEW.tenant_id, OLD.tenant_id);
  v_corpus uuid := coalesce(NEW.corpus_id, OLD.corpus_id);
  n integer;
BEGIN
  -- FOR NO KEY UPDATE: a parent row lock that does not block the foreign-key checks of its children (CLAUDE.md, row locks)
  PERFORM 1 FROM lms.ailab_corpora c WHERE c.tenant_id = v_tenant AND c.id = v_corpus FOR NO KEY UPDATE;
  IF TG_TABLE_NAME = 'ailab_documents' AND TG_OP = 'INSERT' THEN
    SELECT count(*) INTO n FROM lms.ailab_documents d WHERE d.tenant_id = v_tenant AND d.corpus_id = v_corpus;
    IF n > 100 THEN
      RAISE EXCEPTION 'a corpus holds at most 100 documents' USING ERRCODE = 'check_violation', CONSTRAINT = 'ailab_documents_cap';
    END IF;
  END IF;
  UPDATE lms.ailab_corpora c SET version = c.version + 1, updated_at = now() WHERE c.tenant_id = v_tenant AND c.id = v_corpus;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.ailab_corpus_touch() FROM PUBLIC;
CREATE TRIGGER ailab_documents_touch AFTER INSERT OR UPDATE OR DELETE ON lms.ailab_documents
  FOR EACH ROW EXECUTE FUNCTION lms.ailab_corpus_touch();
CREATE TRIGGER ailab_gold_touch AFTER INSERT OR UPDATE OR DELETE ON lms.ailab_gold_questions
  FOR EACH ROW EXECUTE FUNCTION lms.ailab_corpus_touch();

-- ------------------------------------------------------------------ RLS and grants
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ailab_llm_cache', 'ailab_budget_days', 'ailab_budget_tenant_days', 'ailab_llm_calls', 'ailab_usage_months',
                           'ailab_interactions', 'ailab_corpora', 'ailab_documents', 'ailab_gold_questions', 'ailab_rag_runs'] LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))', t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
GRANT SELECT, INSERT ON lms.ailab_llm_cache TO lms_app;
GRANT UPDATE (response, input_tokens, output_tokens, created_by, created_at, expires_at) ON lms.ailab_llm_cache TO lms_app;
GRANT SELECT, INSERT ON lms.ailab_budget_days, lms.ailab_budget_tenant_days TO lms_app;
GRANT UPDATE (calls) ON lms.ailab_budget_days, lms.ailab_budget_tenant_days TO lms_app;
GRANT SELECT, INSERT ON lms.ailab_llm_calls, lms.ailab_interactions, lms.ailab_rag_runs TO lms_app;
GRANT SELECT, INSERT ON lms.ailab_usage_months TO lms_app;
GRANT UPDATE (calls, input_tokens, output_tokens) ON lms.ailab_usage_months TO lms_app;
GRANT SELECT, INSERT, UPDATE ON lms.ailab_corpora TO lms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON lms.ailab_documents, lms.ailab_gold_questions TO lms_app;

-- ------------------------------------------------------------------ retention (worker, no tenant context)
CREATE FUNCTION lms.ailab_purge(p_now timestamptz, p_batch integer)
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
  -- budget rows older than 3 days are of no use any more
  DELETE FROM lms.ailab_budget_days WHERE (tenant_id, membership_id, day) IN
    (SELECT c.tenant_id, c.membership_id, c.day FROM lms.ailab_budget_days c WHERE c.day < (p_now - interval '3 days')::date LIMIT lim);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM lms.ailab_budget_tenant_days WHERE (tenant_id, day) IN
    (SELECT c.tenant_id, c.day FROM lms.ailab_budget_tenant_days c WHERE c.day < (p_now - interval '3 days')::date LIMIT lim);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION lms.ailab_purge(timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.ailab_purge(timestamptz, integer) TO lms_app;

-- ------------------------------------------------------------------ the person's export
CREATE FUNCTION lms.privacy_export_collect_ailab(p_tenant uuid, p_id uuid)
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
                    ORDER BY l0.created_at, l0.id LIMIT 5000) l));
END
$$;
REVOKE ALL ON FUNCTION lms.privacy_export_collect_ailab(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.privacy_export_collect_ailab(uuid, uuid) TO lms_app;

-- ------------------------------------------------------------------ the erasure core: a new step, the function keeps every setting
CREATE TEMP TABLE _erase_before ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS sig,
       (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
       coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'lms' AND p.proname = 'privacy_erase_core';

DO $mig$
DECLARE
  src text;
  mark text := '  RETURN v_out;';
  step text := $step$  -- 12 (step 16) AI Skills Lab: what the person asked, their runs, their calls and the cache entries their questions made.
  DELETE FROM lms.ailab_interactions WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('aiLabInteractionsErased', n);
  DELETE FROM lms.ailab_rag_runs WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  DELETE FROM lms.ailab_llm_calls WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  DELETE FROM lms.ailab_llm_cache WHERE tenant_id = p_tenant AND created_by = r.membership_id;
  DELETE FROM lms.ailab_budget_days WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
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
  IF bad IS NOT NULL OR (SELECT count(*) FROM _erase_before) <> 1 THEN
    RAISE EXCEPTION 'a replaced function lost a setting or a grant: %', coalesce(bad, 'privacy_erase_core not found');
  END IF;
END
$$;
