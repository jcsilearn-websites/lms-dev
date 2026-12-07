-- Step 15, part A.6 (ADR 0028): privacy of the training data.
--  1. privacy_export_collect_training(tenant, export): the member's own program enrolments and certificates as one jsonb object that the
--     export joins to the document of privacy_export_collect (`||`: one statement). NOT included, on purpose: the staff's intervention notes
--     about the person (like the instructors' private notes of the other sections), the evaluation snapshots and their per-rule reasons, a
--     certificate's revocation reason, the signature, other people's data.
--  2. privacy_erase_core also scrubs the TEXT of staff notes about the member (step 9). CREATE OR REPLACE keeps owner and grants; every SET clause
--     is restated; the migration checks proconfig, ACL, SECURITY DEFINER, volatility and owner afterwards (as 0061 and 0065 do).
--  The certificate itself is kept: it is the academic record (docs/data-retention.md). Its holder's name is read through lms.member_identity,
--  so after the erasure it shows the pseudonym; its signature never contained the name; its PDF is purged (trigger of 0079).

CREATE TEMP TABLE _erase_before ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS sig,
       (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
       coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'lms' AND p.proname = 'privacy_erase_core';


CREATE FUNCTION lms.privacy_export_collect_training(p_tenant uuid, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  v_user uuid;
BEGIN
  SELECT e.user_id INTO v_user FROM lms.data_exports e WHERE e.tenant_id = p_tenant AND e.id = p_id AND e.status = 'building';
  IF v_user IS NULL THEN RAISE EXCEPTION 'export is not being built' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object(
    'trainingEnrolments', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('program', tp.title, 'batch', b.name, 'status', bl.status, 'enrolledAt', bl.enrolled_at,
                                                    'removedAt', bl.removed_at) ORDER BY bl.enrolled_at, bl.batch_id), '[]'::jsonb)
        FROM (SELECT bl0.* FROM lms.batch_learners bl0
                JOIN lms.tenant_memberships m ON m.tenant_id = bl0.tenant_id AND m.id = bl0.membership_id
               WHERE bl0.tenant_id = p_tenant AND m.user_id = v_user ORDER BY bl0.enrolled_at, bl0.batch_id LIMIT 1000) bl
        JOIN lms.training_batches b ON b.tenant_id = bl.tenant_id AND b.id = bl.batch_id
        JOIN lms.training_programs tp ON tp.tenant_id = bl.tenant_id AND tp.id = bl.program_id),
    'certificates', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('number', c.code, 'program', tp.title, 'level', c.level, 'status', c.status,
                                                    'issuedAt', c.issued_at, 'revokedAt', c.revoked_at) ORDER BY c.issued_at, c.id), '[]'::jsonb)
        FROM (SELECT c0.* FROM lms.certificates c0
                JOIN lms.tenant_memberships m ON m.tenant_id = c0.tenant_id AND m.id = c0.membership_id
               WHERE c0.tenant_id = p_tenant AND m.user_id = v_user AND c0.status <> 'pending_platform'
               ORDER BY c0.issued_at, c0.id LIMIT 1000) c
        JOIN lms.training_programs tp ON tp.tenant_id = c.tenant_id AND tp.id = c.program_id));
END
$$;
REVOKE ALL ON FUNCTION lms.privacy_export_collect_training(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.privacy_export_collect_training(uuid, uuid) TO lms_app;

CREATE OR REPLACE FUNCTION lms.privacy_erase_core(p_tenant uuid, p_request uuid, p_email text, p_hash bytea, p_kid text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  r lms.erasure_requests;
  v_pseudo text;
  v_out jsonb := '{}'::jsonb;
  v_outbox uuid[];
  n integer;
BEGIN
  SELECT * INTO r FROM lms.erasure_requests e WHERE e.tenant_id = p_tenant AND e.id = p_request AND e.status = 'executing';
  IF NOT FOUND THEN RAISE EXCEPTION 'the request is not executing' USING ERRCODE = 'insufficient_privilege'; END IF;
  -- 1 the pseudonym (random, not derived from anything about the person)
  v_pseudo := 'Former member ' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  INSERT INTO lms.membership_display_overrides (tenant_id, membership_id, pseudonym)
  VALUES (p_tenant, r.membership_id, v_pseudo) ON CONFLICT (tenant_id, membership_id) DO NOTHING;
  -- 2 the membership is removed (the last-admin trigger exempts the owner: the callers checked the rule under its lock)
  UPDATE lms.tenant_memberships SET status = 'removed', updated_at = now() WHERE tenant_id = p_tenant AND id = r.membership_id;
  -- 3 sessions: all of them, and the address and agent they recorded
  v_out := v_out || jsonb_build_object('sessionsRevoked', lms.auth_revoke_user_sessions(r.user_id, NULL, p_tenant));
  UPDATE lms.sessions SET ip = NULL, user_agent = NULL WHERE tenant_id = p_tenant AND user_id = r.user_id;
  -- 4 tokens, the profile's personal fields, bell, preferences, activity
  DELETE FROM lms.auth_tokens WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  UPDATE lms.member_profiles SET phone = NULL, designation = NULL, register_number = NULL, employee_id = NULL
   WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  DELETE FROM lms.notifications WHERE tenant_id = p_tenant AND user_id = r.user_id;
  DELETE FROM lms.notification_preferences WHERE tenant_id = p_tenant AND user_id = r.user_id;
  DELETE FROM lms.member_activity_days WHERE tenant_id = p_tenant AND user_id = r.user_id;
  -- 5 mail: nothing queued is sent, every row of theirs loses the address and the parameters, the provider events lose the address
  SELECT coalesce(array_agg(o.id), ARRAY[]::uuid[]) INTO v_outbox FROM lms.email_outbox o WHERE o.tenant_id = p_tenant AND o.user_id = r.user_id;
  UPDATE lms.email_outbox
     SET status = CASE WHEN status IN ('queued', 'sending') THEN 'skipped' ELSE status END,
         skip_reason = CASE WHEN status IN ('queued', 'sending') THEN 'member_erased' ELSE skip_reason END,
         to_email = 'erased.invalid', params = '{}'::jsonb, last_error = NULL
   WHERE id = ANY (v_outbox);
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('emailsBlanked', n);
  UPDATE lms.email_events SET email = NULL WHERE outbox_id = ANY (v_outbox) AND email IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('emailEventsBlanked', n);
  -- 6 staged import rows with the address; archives of their own data
  UPDATE lms.import_rows SET email = NULL, full_name = NULL, register_number = NULL, employee_id = NULL, phone = NULL, raw = '{}'::jsonb
   WHERE tenant_id = p_tenant AND lower(email) = lower(p_email);
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('importRowsScrubbed', n);
  UPDATE lms.data_exports
     SET status = CASE WHEN status = 'ready' THEN 'expired' WHEN status IN ('queued', 'building') THEN 'failed' ELSE status END,
         error = CASE WHEN status IN ('queued', 'building') THEN 'member erased' ELSE error END
   WHERE tenant_id = p_tenant AND user_id = r.user_id AND status IN ('ready', 'queued', 'building');
  -- 7 the audit trail: only the allowlisted keys of the rows about the member
  v_out := v_out || jsonb_build_object('auditRowsScrubbed', lms.privacy_scrub_audit(p_request));
  -- 8 suppressions of the address: the keyed hash is recorded (the plain address stays while the account lives)
  v_out := v_out || jsonb_build_object('suppressionsSealed', lms.privacy_suppression_seal(p_email, p_hash, p_kid, false));
  -- 9 (step 15) staff notes ABOUT the member: the text goes, the fact that a note was made stays (kind, date, author); the app role cannot update
  --   this table, only this definer function can. Notes the member WROTE about others stay: they are not about the member.
  UPDATE lms.learner_interventions
     SET note = 'Removed when the person was erased', follow_up_on = NULL
   WHERE tenant_id = p_tenant AND membership_id = r.membership_id AND note <> 'Removed when the person was erased';
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('interventionNotesScrubbed', n);
  RETURN v_out;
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
