-- Step 15 B (ADR 0029): the recorded answers of speaking questions. The BYTES live in object storage only (`<tenant id>/<recording id>`);
-- this table says whose they are, which question they answer and whether the object still has to be removed.
--
-- A recording is personal data. Writes happen only through the definer functions below (the app can SELECT).
-- Lock order: the learner's advisory lock ('recording:<tenant><participant>') -> the attempt row -> the recording row.
-- A row is never deleted by the app: it is marked 'deleted' (erased, rejected, abandoned) and the sweeper removes the object, then sets
-- removed_at. The object of a row younger than the life of its upload URL is left for the next round, so a late PUT cannot outlive it.

CREATE TABLE lms.speaking_recordings (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  position smallint NOT NULL,
  participant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  -- the caller's idempotency key: one per intended recording
  request_key uuid NOT NULL,
  storage_key text NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/mp4')),
  declared_size integer NOT NULL CHECK (declared_size BETWEEN 1 AND 10485760),
  duration_ms integer CHECK (duration_ms >= 0),
  sha256 text CHECK (length(sha256) = 64),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'deleted')),
  deleted_reason text CHECK (deleted_reason IN ('erased', 'rejected', 'abandoned')),
  created_at timestamptz NOT NULL,
  confirmed_at timestamptz,
  deleted_at timestamptz,
  removed_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT speaking_recordings_request_key UNIQUE (tenant_id, participant_id, request_key),
  CONSTRAINT speaking_recordings_question_fk FOREIGN KEY (tenant_id, attempt_id, position)
    REFERENCES lms.attempt_questions (tenant_id, attempt_id, position) ON DELETE RESTRICT,
  CONSTRAINT speaking_recordings_participant_fk FOREIGN KEY (tenant_id, participant_id)
    REFERENCES lms.course_participants (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT speaking_recordings_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX speaking_recordings_question_idx ON lms.speaking_recordings (tenant_id, attempt_id, position);
CREATE INDEX speaking_recordings_learner_idx ON lms.speaking_recordings (tenant_id, participant_id, created_at);
CREATE INDEX speaking_recordings_membership_idx ON lms.speaking_recordings (tenant_id, membership_id);
CREATE INDEX speaking_recordings_live_idx ON lms.speaking_recordings (tenant_id, created_at) WHERE removed_at IS NULL;

ALTER TABLE lms.speaking_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.speaking_recordings FORCE ROW LEVEL SECURITY;
CREATE POLICY speaking_recordings_all ON lms.speaking_recordings FOR ALL TO lms_app
  USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    EXECUTE format('CREATE POLICY owner_all ON lms.speaking_recordings FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
  END IF;
END
$$;
GRANT SELECT ON lms.speaking_recordings TO lms_app;

-- ---------------------------------------------------------------- the caller's own attempt (internal)
CREATE FUNCTION lms.recording_own_attempt(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid)
RETURNS TABLE (participant_id uuid, membership_id uuid, status text, deadline_at timestamptz)
LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$
  SELECT a.participant_id, cp.membership_id, a.status::text, a.deadline_at
    FROM lms.attempts a
    JOIN lms.course_participants cp ON cp.tenant_id = a.tenant_id AND cp.id = a.participant_id AND cp.status = 'active'
    JOIN lms.tenant_memberships tm ON tm.tenant_id = cp.tenant_id AND tm.id = cp.membership_id AND tm.status = 'active'
   WHERE a.tenant_id = p_tenant AND a.id = p_attempt AND a.offering_id = p_offering AND tm.user_id = p_user
$$;
REVOKE ALL ON FUNCTION lms.recording_own_attempt(uuid, uuid, uuid, uuid) FROM PUBLIC;

-- ---------------------------------------------------------------- ask to upload
CREATE FUNCTION lms.recording_begin(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid, p_position integer, p_request_key uuid,
                                    p_id uuid, p_type text, p_size integer, p_grace integer, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  att record;
  rec lms.speaking_recordings;
  v_max integer;
BEGIN
  SELECT * INTO att FROM lms.recording_own_attempt(p_tenant, p_user, p_offering, p_attempt);
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  -- one learner's requests are serialised: the caps below are decided on what is really there
  PERFORM pg_advisory_xact_lock(hashtextextended('recording:' || p_tenant::text || att.participant_id::text, 0));
  PERFORM 1 FROM lms.attempts a WHERE a.tenant_id = p_tenant AND a.id = p_attempt FOR SHARE;
  SELECT * INTO att FROM lms.recording_own_attempt(p_tenant, p_user, p_offering, p_attempt);

  SELECT coalesce((v.presentation ->> 'maxSeconds')::integer, 120) INTO v_max
    FROM lms.attempt_questions aq
    JOIN lms.question_versions v ON v.tenant_id = aq.tenant_id AND v.id = aq.question_version_id
   WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt AND aq.position = p_position AND v.type = 'speaking';

  SELECT * INTO rec FROM lms.speaking_recordings r
   WHERE r.tenant_id = p_tenant AND r.participant_id = att.participant_id AND r.request_key = p_request_key;
  IF FOUND THEN
    IF rec.attempt_id <> p_attempt OR rec.position <> p_position OR rec.content_type <> p_type OR rec.declared_size <> p_size
       OR rec.status = 'deleted' THEN
      RETURN jsonb_build_object('result', 'key_reused');
    END IF;
    RETURN jsonb_build_object('result', 'ok', 'id', rec.id, 'key', rec.storage_key, 'status', rec.status, 'maxSeconds', v_max);
  END IF;

  IF att.status <> 'in_progress' THEN RETURN jsonb_build_object('result', 'submitted'); END IF;
  IF p_now > att.deadline_at + make_interval(secs => p_grace) THEN RETURN jsonb_build_object('result', 'closed'); END IF;
  IF v_max IS NULL THEN RETURN jsonb_build_object('result', 'not_speaking'); END IF;
  IF (SELECT count(*) FROM lms.speaking_recordings r
       WHERE r.tenant_id = p_tenant AND r.attempt_id = p_attempt AND r.position = p_position AND r.status <> 'deleted') >= 5 THEN
    RETURN jsonb_build_object('result', 'too_many');
  END IF;
  IF (SELECT count(*) FROM lms.speaking_recordings r
       WHERE r.tenant_id = p_tenant AND r.participant_id = att.participant_id AND r.created_at > p_now - interval '1 hour') >= 60 THEN
    RETURN jsonb_build_object('result', 'rate_limited');
  END IF;

  INSERT INTO lms.speaking_recordings (tenant_id, id, attempt_id, position, participant_id, membership_id, request_key, storage_key,
                                       content_type, declared_size, created_at)
  VALUES (p_tenant, p_id, p_attempt, p_position, att.participant_id, att.membership_id, p_request_key,
          p_tenant::text || '/' || p_id::text, p_type, p_size, p_now);
  RETURN jsonb_build_object('result', 'ok', 'id', p_id, 'key', p_tenant::text || '/' || p_id::text, 'status', 'pending', 'maxSeconds', v_max);
END
$$;
REVOKE ALL ON FUNCTION lms.recording_begin(uuid, uuid, uuid, uuid, integer, uuid, uuid, text, integer, integer, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recording_begin(uuid, uuid, uuid, uuid, integer, uuid, uuid, text, integer, integer, timestamptz) TO lms_app;

-- ---------------------------------------------------------------- confirm: what the server expects of the object
CREATE FUNCTION lms.recording_expected(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid, p_recording uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  SELECT coalesce((
    SELECT jsonb_build_object('result', 'ok', 'key', r.storage_key, 'contentType', r.content_type, 'size', r.declared_size,
                              'status', r.status, 'durationMs', r.duration_ms, 'attemptStatus', a.status,
                              'maxSeconds', coalesce((v.presentation ->> 'maxSeconds')::integer, 120))
      FROM lms.recording_own_attempt(p_tenant, p_user, p_offering, p_attempt) a
      JOIN lms.speaking_recordings r ON r.tenant_id = p_tenant AND r.id = p_recording AND r.attempt_id = p_attempt
                                    AND r.participant_id = a.participant_id AND r.status <> 'deleted'
      JOIN lms.attempt_questions aq ON aq.tenant_id = p_tenant AND aq.attempt_id = r.attempt_id AND aq.position = r.position
      JOIN lms.question_versions v ON v.tenant_id = aq.tenant_id AND v.id = aq.question_version_id),
    jsonb_build_object('result', 'not_found'))
$$;
REVOKE ALL ON FUNCTION lms.recording_expected(uuid, uuid, uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recording_expected(uuid, uuid, uuid, uuid, uuid) TO lms_app;

-- the verdict of the server's own look at the bytes: accepted (ready) or refused (marked for removal). One transaction with its audit row.
CREATE FUNCTION lms.recording_finish(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid, p_recording uuid, p_accepted boolean,
                                     p_duration_ms integer, p_sha256 text, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  att record;
  rec lms.speaking_recordings;
BEGIN
  SELECT * INTO att FROM lms.recording_own_attempt(p_tenant, p_user, p_offering, p_attempt);
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  PERFORM 1 FROM lms.attempts a WHERE a.tenant_id = p_tenant AND a.id = p_attempt FOR SHARE;
  SELECT * INTO att FROM lms.recording_own_attempt(p_tenant, p_user, p_offering, p_attempt);
  SELECT * INTO rec FROM lms.speaking_recordings r
   WHERE r.tenant_id = p_tenant AND r.id = p_recording AND r.attempt_id = p_attempt AND r.participant_id = att.participant_id
   FOR UPDATE;
  IF NOT FOUND OR rec.status = 'deleted' THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF rec.status = 'ready' THEN RETURN jsonb_build_object('result', 'ok', 'durationMs', rec.duration_ms); END IF;
  IF att.status <> 'in_progress' THEN RETURN jsonb_build_object('result', 'submitted'); END IF;
  IF p_accepted THEN
    UPDATE lms.speaking_recordings SET status = 'ready', duration_ms = p_duration_ms, sha256 = p_sha256, confirmed_at = p_now
     WHERE tenant_id = p_tenant AND id = p_recording;
  ELSE
    UPDATE lms.speaking_recordings SET status = 'deleted', deleted_reason = 'rejected', deleted_at = p_now
     WHERE tenant_id = p_tenant AND id = p_recording;
  END IF;
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  VALUES (lms.uuid_v7(), p_tenant, p_user, CASE WHEN p_accepted THEN 'recording.upload' ELSE 'recording.reject' END, 'recording',
          p_recording::text, jsonb_build_object('attemptId', p_attempt, 'position', rec.position));
  RETURN jsonb_build_object('result', 'ok', 'durationMs', p_duration_ms);
END
$$;
REVOKE ALL ON FUNCTION lms.recording_finish(uuid, uuid, uuid, uuid, uuid, boolean, integer, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recording_finish(uuid, uuid, uuid, uuid, uuid, boolean, integer, text, timestamptz) TO lms_app;

-- ---------------------------------------------------------------- fetch: the learner, the offering's staff, an administrator. Audited.
-- p_review_all: the application's answer to "may this person hear every recording of the college" (permission recording.review).
CREATE FUNCTION lms.recording_access(p_tenant uuid, p_user uuid, p_offering uuid, p_recording uuid, p_review_all boolean)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  rec record;
  v_as text;
BEGIN
  SELECT r.storage_key, r.content_type, r.membership_id, r.attempt_id INTO rec
    FROM lms.speaking_recordings r
    JOIN lms.attempts a ON a.tenant_id = r.tenant_id AND a.id = r.attempt_id AND a.offering_id = p_offering
   WHERE r.tenant_id = p_tenant AND r.id = p_recording AND r.status = 'ready';
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  SELECT CASE WHEN cp.membership_id = rec.membership_id AND cp.participation = 'learner' THEN 'learner'
              WHEN cp.participation IN ('instructor', 'assistant') THEN 'staff' END INTO v_as
    FROM lms.course_participants cp
    JOIN lms.tenant_memberships tm ON tm.tenant_id = cp.tenant_id AND tm.id = cp.membership_id AND tm.status = 'active'
   WHERE cp.tenant_id = p_tenant AND cp.offering_id = p_offering AND tm.user_id = p_user AND cp.status = 'active';
  IF v_as IS NULL AND p_review_all THEN v_as := 'admin'; END IF;
  IF v_as IS NULL THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  VALUES (lms.uuid_v7(), p_tenant, p_user, 'recording.fetch', 'recording', p_recording::text,
          jsonb_build_object('attemptId', rec.attempt_id, 'as', v_as));
  RETURN jsonb_build_object('result', 'ok', 'key', rec.storage_key, 'contentType', rec.content_type, 'as', v_as);
END
$$;
REVOKE ALL ON FUNCTION lms.recording_access(uuid, uuid, uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recording_access(uuid, uuid, uuid, uuid, boolean) TO lms_app;

-- ---------------------------------------------------------------- the sweeper (worker; all colleges)
-- Marks what was abandoned (an upload never finished within a day; a finished one that no answer names once the attempt is over),
-- then returns what is marked and old enough to be removed from storage.
CREATE FUNCTION lms.recording_sweep(p_now timestamptz, p_limit integer)
RETURNS TABLE (r_id uuid, r_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  WITH due AS (
    SELECT r.tenant_id, r.id FROM lms.speaking_recordings r
     WHERE r.removed_at IS NULL AND r.status <> 'deleted' AND r.created_at <= p_now - interval '1 day'
       AND (r.status = 'pending'
            OR (NOT EXISTS (SELECT 1 FROM lms.attempt_questions aq
                             WHERE aq.tenant_id = r.tenant_id AND aq.attempt_id = r.attempt_id AND aq.position = r.position
                               AND aq.answer ->> 'r' = r.id::text)
                AND EXISTS (SELECT 1 FROM lms.attempts a
                             WHERE a.tenant_id = r.tenant_id AND a.id = r.attempt_id AND a.status <> 'in_progress')))
     LIMIT least(greatest(p_limit, 1), 500)
     FOR UPDATE OF r SKIP LOCKED),
  marked AS (
    UPDATE lms.speaking_recordings r SET status = 'deleted', deleted_reason = 'abandoned', deleted_at = p_now
      FROM due WHERE r.tenant_id = due.tenant_id AND r.id = due.id
    RETURNING r.tenant_id, r.id)
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  SELECT lms.uuid_v7(), m.tenant_id, NULL, 'recording.abandoned', 'recording', m.id::text, '{}'::jsonb FROM marked m;

  RETURN QUERY
  SELECT r.id, r.storage_key FROM lms.speaking_recordings r
   WHERE r.removed_at IS NULL AND r.status = 'deleted' AND r.created_at <= p_now - interval '15 minutes'
   ORDER BY r.created_at LIMIT least(greatest(p_limit, 1), 500);
END
$$;
REVOKE ALL ON FUNCTION lms.recording_sweep(timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recording_sweep(timestamptz, integer) TO lms_app;

CREATE FUNCTION lms.recording_removed(p_ids uuid[], p_now timestamptz)
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  WITH u AS (UPDATE lms.speaking_recordings SET removed_at = p_now
              WHERE id = ANY (p_ids) AND status = 'deleted' AND removed_at IS NULL RETURNING 1)
  SELECT count(*)::integer FROM u
$$;
REVOKE ALL ON FUNCTION lms.recording_removed(uuid[], timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.recording_removed(uuid[], timestamptz) TO lms_app;

-- ---------------------------------------------------------------- an answer may name only a recording of THIS attempt and question
-- attempt_save of 0038 with one more condition on the write (same signature: owner and grants stay).
CREATE OR REPLACE FUNCTION lms.attempt_save(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid, p_answers jsonb, p_events jsonb,
                                            p_grace integer, p_arrival timestamptz DEFAULT NULL, p_max_age integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  att lms.attempts;
  res jsonb;
  n_events integer;
  arr timestamptz := lms.effective_arrival(p_arrival, p_max_age);
BEGIN
  SELECT a.* INTO att FROM lms.attempts a
   WHERE a.tenant_id = p_tenant AND a.id = p_attempt AND a.offering_id = p_offering
     AND EXISTS (SELECT 1 FROM lms.course_participants cp
                   JOIN lms.tenant_memberships tm ON tm.tenant_id = cp.tenant_id AND tm.id = cp.membership_id
                  WHERE cp.tenant_id = a.tenant_id AND cp.id = a.participant_id AND cp.status = 'active'
                    AND tm.user_id = p_user AND tm.status = 'active')
     FOR NO KEY UPDATE OF a;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF att.status <> 'in_progress' THEN RETURN jsonb_build_object('result', 'submitted'); END IF;
  -- the deadline is checked against when the request ARRIVED, not against how long it waited for this connection
  IF arr > att.deadline_at + make_interval(secs => p_grace) THEN
    PERFORM lms.attempts_finalize(ARRAY[p_tenant], ARRAY[att.id], 'deadline');
    RETURN jsonb_build_object('result', 'closed');
  END IF;

  IF jsonb_typeof(p_events) = 'array' AND jsonb_array_length(p_events) > 0 THEN
    INSERT INTO lms.attempt_events (tenant_id, attempt_id, n, at, kind)
    SELECT p_tenant, p_attempt, (att.event_count + e.ord)::smallint,
           CASE WHEN (e.v ->> 't') ~ '^[0-9]{10,14}$'
                     AND to_timestamp((e.v ->> 't')::numeric / 1000) BETWEEN now() - interval '1 day' AND now()
                THEN to_timestamp((e.v ->> 't')::numeric / 1000) ELSE now() END,
           e.v ->> 'k'
      FROM jsonb_array_elements(p_events) WITH ORDINALITY e(v, ord)
     WHERE e.ord <= 50 AND att.event_count + e.ord <= 300
       AND (e.v ->> 'k') IN ('hidden', 'visible', 'blur', 'focus', 'offline', 'online', 'resume');
    GET DIAGNOSTICS n_events = ROW_COUNT;
    IF n_events > 0 THEN
      UPDATE lms.attempts SET event_count = (event_count + n_events)::smallint WHERE tenant_id = p_tenant AND id = p_attempt;
    END IF;
  END IF;

  IF jsonb_typeof(p_answers) = 'array' AND jsonb_array_length(p_answers) > 0 THEN
    WITH inc AS (
      SELECT DISTINCT ON (p) p, a, rev, f, at, ms
        FROM (SELECT (e ->> 'p')::integer AS p,
                     CASE WHEN jsonb_typeof(e -> 'a') = 'object' THEN e -> 'a' END AS a,
                     (e ->> 'rev')::integer AS rev,
                     coalesce((e ->> 'f')::boolean, false) AS f,
                     coalesce((e ->> 'at')::bigint, 0) AS at,
                     least(greatest(coalesce((e ->> 'ms')::integer, 0), 0), 300000) AS ms
                FROM jsonb_array_elements(p_answers) WITH ORDINALITY x(e, ord) WHERE ord <= 100) q
       ORDER BY p, rev DESC, at DESC),
    upd AS (
      UPDATE lms.attempt_questions aq
         SET answer = inc.a, rev = inc.rev, client_at = inc.at, flagged = inc.f, answered_at = now(),
             spent_ms = least(aq.spent_ms + inc.ms, 2000000000)
        FROM inc
       WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt AND aq.position = inc.p
         AND (aq.rev, aq.client_at) < (inc.rev, inc.at) AND inc.rev >= 1
         AND (inc.a IS NULL OR octet_length(inc.a::text) <= 60000)
         AND (inc.a ->> 'r' IS NULL
              OR EXISTS (SELECT 1 FROM lms.speaking_recordings r
                          WHERE r.tenant_id = p_tenant AND r.attempt_id = p_attempt AND r.position = inc.p
                            AND r.id::text = inc.a ->> 'r' AND r.status = 'ready'))
      RETURNING aq.position)
    SELECT jsonb_build_object('applied', (SELECT count(*) FROM upd),
             'stale', coalesce((SELECT jsonb_agg(jsonb_build_object('position', aq.position, 'rev', aq.rev,
                                                                    'answer', aq.answer, 'flagged', aq.flagged))
                                  FROM inc JOIN lms.attempt_questions aq ON aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt
                                                                          AND aq.position = inc.p
                                 WHERE inc.p NOT IN (SELECT position FROM upd)), '[]'::jsonb))
      INTO res;
  ELSE
    res := jsonb_build_object('applied', 0, 'stale', '[]'::jsonb);
  END IF;
  RETURN res || jsonb_build_object('result', 'ok', 'serverNow', now(), 'deadlineAt', att.deadline_at);
END
$$;

-- ---------------------------------------------------------------- privacy: the export and the erasure
CREATE FUNCTION lms.privacy_export_collect_recordings(p_tenant uuid, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  v_user uuid;
BEGIN
  SELECT e.user_id INTO v_user FROM lms.data_exports e WHERE e.tenant_id = p_tenant AND e.id = p_id AND e.status = 'building';
  IF v_user IS NULL THEN RAISE EXCEPTION 'export is not being built' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('recordings', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'storageKey', r.storage_key, 'contentType', r.content_type,
                                                 'sizeBytes', r.declared_size, 'durationSeconds', round(r.duration_ms / 1000.0, 1),
                                                 'recordedAt', r.confirmed_at, 'quiz', i.title, 'question', r.position)
                              ORDER BY r.confirmed_at, r.id), '[]'::jsonb)
      FROM (SELECT r0.* FROM lms.speaking_recordings r0
              JOIN lms.tenant_memberships m ON m.tenant_id = r0.tenant_id AND m.id = r0.membership_id
             WHERE r0.tenant_id = p_tenant AND m.user_id = v_user AND r0.status = 'ready'
             ORDER BY r0.confirmed_at, r0.id LIMIT 1000) r
      JOIN lms.attempts a ON a.tenant_id = r.tenant_id AND a.id = r.attempt_id
      JOIN lms.content_items i ON i.tenant_id = a.tenant_id AND i.id = a.assessment_item_id));
END
$$;
REVOKE ALL ON FUNCTION lms.privacy_export_collect_recordings(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.privacy_export_collect_recordings(uuid, uuid) TO lms_app;

-- privacy_erase_core of 0081 with step 10: the member's recordings are marked; the sweeper removes the objects. The college erasure, the
-- account erasure and the re-apply from the ledger after a restore all come through here, so a restored recording is marked again.
CREATE TEMP TABLE _erase_before ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS sig,
       (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
       coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'lms' AND p.proname = 'privacy_erase_core';

DO $$
DECLARE
  src text;
  mark text := '  RETURN v_out;';
  step text := $step$  -- 10 (step 15 B) the member's recorded answers
  UPDATE lms.speaking_recordings
     SET status = 'deleted', deleted_reason = 'erased', deleted_at = now()
   WHERE tenant_id = p_tenant AND membership_id = r.membership_id AND status <> 'deleted';
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('recordingsErased', n);
$step$;
BEGIN
  src := pg_get_functiondef('lms.privacy_erase_core(uuid,uuid,text,bytea,text)'::regprocedure);
  IF (length(src) - length(replace(src, mark, ''))) <> length(mark) THEN
    RAISE EXCEPTION 'privacy_erase_core does not have exactly one place for the new step';
  END IF;
  EXECUTE replace(src, mark, step || mark);
END
$$;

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
