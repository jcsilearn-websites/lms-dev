-- Step 15, part A.4 (ADR 0028): certificates. An immutable, signed record issued after an administrator's approval (and, when the program
-- asks for it, a second approval by a platform administrator). Revocation is a status with a reason; nothing is ever deleted.
-- The record holds NO name: the holder is shown through lms.member_identity, so an erased person is shown by their pseudonym everywhere and the
-- signature (which covers the code, the college, the program, the person's membership id, the evaluation snapshot and the issue instant) stays valid.
-- The PDF object does hold the name, so an erasure schedules its deletion (the triggers at the end).

CREATE TABLE lms.certificates (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  evaluation_id uuid NOT NULL,
  level text NOT NULL,
  -- the public, non-guessable number: 16 random Crockford base32 characters + 1 check character (core/certificate-code.ts), globally unique
  code text NOT NULL CHECK (code ~ '^[0-9A-HJKMNP-TV-Z]{17}$'),
  -- `v2.<key id>.<payload>.<mac>` from the signing-key ring (core/keyring.ts, purpose 'certificate')
  signature text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending_platform', 'issued', 'revoked')),
  issued_at timestamptz NOT NULL,
  issued_by uuid NOT NULL,
  platform_approved_at timestamptz,
  platform_approved_by uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text CHECK (revoke_reason IS NULL OR length(revoke_reason) BETWEEN 1 AND 1000),
  request_key uuid NOT NULL,
  pdf_state text NOT NULL DEFAULT 'none' CHECK (pdf_state IN ('none', 'pending', 'ready', 'failed', 'purged')),
  pdf_key text,
  pdf_size bigint CHECK (pdf_size IS NULL OR pdf_size >= 0),
  pdf_sha256 text,
  pdf_generated_at timestamptz,
  pdf_purge_after timestamptz,
  CONSTRAINT certificates_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT certificates_code_key UNIQUE (code),
  CONSTRAINT certificates_request_key_key UNIQUE (tenant_id, request_key),
  CONSTRAINT certificates_revoked_ck CHECK ((status = 'revoked') = (revoked_at IS NOT NULL AND revoke_reason IS NOT NULL)),
  CONSTRAINT certificates_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificates_batch_fk FOREIGN KEY (tenant_id, program_id, batch_id)
    REFERENCES lms.training_batches (tenant_id, program_id, id) ON DELETE RESTRICT,
  -- academic history: never cascades from a membership
  CONSTRAINT certificates_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificates_evaluation_fk FOREIGN KEY (tenant_id, evaluation_id)
    REFERENCES lms.program_evaluations (tenant_id, id) ON DELETE RESTRICT
);
-- ONE live certificate per person and program: concurrent approvals cannot issue two (a revoked one does not count)
CREATE UNIQUE INDEX certificates_one_live_idx ON lms.certificates (tenant_id, program_id, membership_id)
  WHERE status IN ('pending_platform', 'issued');
CREATE INDEX certificates_list_idx ON lms.certificates (tenant_id, id DESC);
CREATE INDEX certificates_program_idx ON lms.certificates (tenant_id, program_id, status, id);
CREATE INDEX certificates_member_idx ON lms.certificates (tenant_id, membership_id, id DESC);
CREATE INDEX certificates_pending_idx ON lms.certificates (id) WHERE status = 'pending_platform';
CREATE INDEX certificates_purge_idx ON lms.certificates (pdf_purge_after) WHERE pdf_key IS NOT NULL AND pdf_purge_after IS NOT NULL;

ALTER TABLE lms.certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.certificates FORCE ROW LEVEL SECURITY;
CREATE POLICY certificates_all ON lms.certificates FOR ALL TO lms_app
  USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    EXECUTE format('CREATE POLICY owner_all ON lms.certificates FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
  END IF;
END
$$;
-- written only by the definer functions below
GRANT SELECT ON lms.certificates TO lms_app;

-- ---------------------------------------------------------------- immutability: the record never changes, only its status moves forward
CREATE FUNCTION lms.certificates_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = lms, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'certificates are never deleted' USING ERRCODE = 'check_violation', CONSTRAINT = 'certificates_immutable';
  END IF;
  IF (OLD.id, OLD.tenant_id, OLD.program_id, OLD.batch_id, OLD.membership_id, OLD.evaluation_id, OLD.level, OLD.code, OLD.signature,
      OLD.issued_at, OLD.issued_by, OLD.request_key)
     IS DISTINCT FROM
     (NEW.id, NEW.tenant_id, NEW.program_id, NEW.batch_id, NEW.membership_id, NEW.evaluation_id, NEW.level, NEW.code, NEW.signature,
      NEW.issued_at, NEW.issued_by, NEW.request_key) THEN
    RAISE EXCEPTION 'a certificate record is immutable' USING ERRCODE = 'check_violation', CONSTRAINT = 'certificates_immutable';
  END IF;
  IF OLD.status = 'revoked' AND (NEW.status <> 'revoked' OR (OLD.revoked_at, OLD.revoked_by, OLD.revoke_reason) IS DISTINCT FROM (NEW.revoked_at, NEW.revoked_by, NEW.revoke_reason)) THEN
    RAISE EXCEPTION 'a revoked certificate stays revoked' USING ERRCODE = 'check_violation', CONSTRAINT = 'certificates_immutable';
  END IF;
  IF OLD.status = 'issued' AND NEW.status = 'pending_platform' THEN
    RAISE EXCEPTION 'an issued certificate cannot go back to pending' USING ERRCODE = 'check_violation', CONSTRAINT = 'certificates_immutable';
  END IF;
  IF OLD.platform_approved_at IS NOT NULL AND (OLD.platform_approved_at, OLD.platform_approved_by) IS DISTINCT FROM (NEW.platform_approved_at, NEW.platform_approved_by) THEN
    RAISE EXCEPTION 'the platform approval is final' USING ERRCODE = 'check_violation', CONSTRAINT = 'certificates_immutable';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION lms.certificates_guard() FROM PUBLIC;
CREATE TRIGGER certificates_guard BEFORE UPDATE OR DELETE ON lms.certificates
  FOR EACH ROW EXECUTE FUNCTION lms.certificates_guard();

-- ---------------------------------------------------------------- one JSON shape for the callers
CREATE FUNCTION lms.certificate_ref(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = lms, pg_temp
AS $$ SELECT jsonb_build_object('id', c.id, 'status', c.status, 'code', c.code, 'level', c.level) FROM lms.certificates c WHERE c.id = p_id $$;
REVOKE ALL ON FUNCTION lms.certificate_ref(uuid) FROM PUBLIC;

-- ---------------------------------------------------------------- approval and issue
-- The service evaluated the learner first (its snapshot id is bound into the signature). Under the person's lock this function evaluates AGAIN: when the
-- snapshot is not the same one the learner's data changed meanwhile and nothing is issued ('stale': the service signs again and retries).
CREATE FUNCTION lms.certificate_issue(
  p_tenant uuid, p_program uuid, p_membership uuid, p_actor uuid, p_request_key uuid, p_code text, p_signature text, p_evaluation uuid, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  c lms.certificates;
  ev jsonb;
  prog lms.training_programs;
  v_batch uuid;
  v_status text;
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('certificate:' || p_tenant::text || p_program::text || p_membership::text, 0));
  IF NOT EXISTS (SELECT 1 FROM lms.tenant_memberships m WHERE m.tenant_id = p_tenant AND m.user_id = p_actor AND m.role = 'institution_admin' AND m.status = 'active') THEN
    RETURN jsonb_build_object('result', 'forbidden');
  END IF;
  SELECT * INTO c FROM lms.certificates x WHERE x.tenant_id = p_tenant AND x.request_key = p_request_key;
  IF FOUND THEN
    IF c.program_id = p_program AND c.membership_id = p_membership AND c.issued_by = p_actor THEN
      RETURN jsonb_build_object('result', 'ok', 'replay', true, 'id', c.id);
    END IF;
    RETURN jsonb_build_object('result', 'request_key_reused');
  END IF;
  SELECT * INTO c FROM lms.certificates x
   WHERE x.tenant_id = p_tenant AND x.program_id = p_program AND x.membership_id = p_membership AND x.status IN ('pending_platform', 'issued');
  IF FOUND THEN RETURN jsonb_build_object('result', 'ok', 'already', true, 'id', c.id); END IF;

  SELECT * INTO prog FROM lms.training_programs p WHERE p.tenant_id = p_tenant AND p.id = p_program;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'program_not_found'); END IF;
  IF NOT EXISTS (SELECT 1 FROM lms.tenant_memberships m WHERE m.tenant_id = p_tenant AND m.id = p_membership AND m.status = 'active') THEN
    RETURN jsonb_build_object('result', 'learner_not_active');
  END IF;
  ev := lms.program_evaluate(p_tenant, p_program, p_membership, p_now);
  IF ev ->> 'result' <> 'ok' THEN RETURN jsonb_build_object('result', ev ->> 'result'); END IF;
  IF NOT (ev ->> 'eligible')::boolean THEN RETURN jsonb_build_object('result', 'not_eligible', 'rules', ev -> 'rules'); END IF;
  IF (ev ->> 'evaluationId')::uuid IS DISTINCT FROM p_evaluation THEN RETURN jsonb_build_object('result', 'stale'); END IF;

  SELECT bl.batch_id INTO v_batch FROM lms.batch_learners bl
   WHERE bl.tenant_id = p_tenant AND bl.program_id = p_program AND bl.membership_id = p_membership AND bl.status = 'active'
   ORDER BY bl.enrolled_at DESC, bl.batch_id LIMIT 1;
  v_status := CASE WHEN prog.require_platform_approval THEN 'pending_platform' ELSE 'issued' END;
  v_id := lms.uuid_v7();
  INSERT INTO lms.certificates (id, tenant_id, program_id, batch_id, membership_id, evaluation_id, level, code, signature, status, issued_at, issued_by,
                                request_key, pdf_state)
  VALUES (v_id, p_tenant, p_program, v_batch, p_membership, p_evaluation, ev ->> 'level', p_code, p_signature, v_status, p_now, p_actor,
          p_request_key, CASE WHEN v_status = 'issued' THEN 'pending' ELSE 'none' END);
  IF v_status = 'issued' THEN
    INSERT INTO lms.jobs (id, queue, tenant_id, payload, max_attempts)
    VALUES (lms.uuid_v7(), 'certificates.pdf', p_tenant, jsonb_build_object('certificateId', v_id), 5);
  END IF;
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  VALUES (lms.uuid_v7(), p_tenant, p_actor, 'certificate.approved', 'certificate', v_id::text,
          jsonb_build_object('programId', p_program, 'membershipId', p_membership, 'level', ev ->> 'level', 'status', v_status, 'evaluationId', p_evaluation));
  RETURN jsonb_build_object('result', 'ok', 'id', v_id, 'status', v_status);
END
$$;
REVOKE ALL ON FUNCTION lms.certificate_issue(uuid, uuid, uuid, uuid, uuid, text, text, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_issue(uuid, uuid, uuid, uuid, uuid, text, text, uuid, timestamptz) TO lms_app;

-- ---------------------------------------------------------------- the second approval (platform administrator)
CREATE FUNCTION lms.platform_certificate_approve(p_actor uuid, p_certificate uuid, p_audit_id uuid, p_ip inet, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  c lms.certificates;
  v_meta jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM lms.users u WHERE u.id = p_actor AND u.is_platform_admin) THEN
    RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO c FROM lms.certificates x WHERE x.id = p_certificate FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF c.status = 'issued' AND c.platform_approved_at IS NOT NULL THEN RETURN jsonb_build_object('result', 'ok', 'replay', true, 'id', c.id); END IF;
  IF c.status <> 'pending_platform' THEN RETURN jsonb_build_object('result', 'not_pending', 'status', c.status); END IF;
  UPDATE lms.certificates SET status = 'issued', platform_approved_at = p_now, platform_approved_by = p_actor, pdf_state = 'pending' WHERE id = c.id;
  INSERT INTO lms.jobs (id, queue, tenant_id, payload, max_attempts)
  VALUES (lms.uuid_v7(), 'certificates.pdf', c.tenant_id, jsonb_build_object('certificateId', c.id), 5);
  v_meta := jsonb_build_object('certificateId', c.id, 'programId', c.program_id, 'level', c.level);
  INSERT INTO lms.platform_audit_log (id, actor_user_id, action, target_type, target_id, metadata, ip)
  VALUES (p_audit_id, p_actor, 'platform.certificate_approved', 'certificate', c.id::text, v_meta || jsonb_build_object('tenantId', c.tenant_id), p_ip);
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  VALUES (p_audit_id, c.tenant_id, p_actor, 'certificate.platform_approved', 'certificate', c.id::text, v_meta || '{"viaPlatformAdmin": true}'::jsonb);
  RETURN jsonb_build_object('result', 'ok', 'id', c.id);
END
$$;
REVOKE ALL ON FUNCTION lms.platform_certificate_approve(uuid, uuid, uuid, inet, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.platform_certificate_approve(uuid, uuid, uuid, inet, timestamptz) TO lms_app;

-- certificates waiting for the second approval, oldest first (keyset on the id); the holder is shown through the identity view
CREATE FUNCTION lms.platform_certificates_pending(p_actor uuid, p_limit integer, p_after uuid)
RETURNS TABLE (r_id uuid, r_tenant_id uuid, r_tenant_slug text, r_program_title text, r_level text, r_code text, r_issued_at timestamptz, r_holder text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM lms.users u WHERE u.id = p_actor AND u.is_platform_admin) THEN
    RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT c.id, c.tenant_id, t.slug, p.title, c.level, c.code, c.issued_at, mi.display_name
      FROM lms.certificates c
      JOIN lms.tenants t ON t.id = c.tenant_id
      JOIN lms.training_programs p ON p.tenant_id = c.tenant_id AND p.id = c.program_id
      JOIN lms.member_identity mi ON mi.tenant_id = c.tenant_id AND mi.membership_id = c.membership_id
     WHERE c.status = 'pending_platform' AND (p_after IS NULL OR c.id > p_after)
     ORDER BY c.id LIMIT least(greatest(p_limit, 1), 101);
END
$$;
REVOKE ALL ON FUNCTION lms.platform_certificates_pending(uuid, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.platform_certificates_pending(uuid, integer, uuid) TO lms_app;

-- ---------------------------------------------------------------- revocation (a status and a reason; the record stays)
CREATE FUNCTION lms.certificate_revoke(p_tenant uuid, p_certificate uuid, p_actor uuid, p_reason text, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  c lms.certificates;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM lms.tenant_memberships m WHERE m.tenant_id = p_tenant AND m.user_id = p_actor AND m.role = 'institution_admin' AND m.status = 'active') THEN
    RETURN jsonb_build_object('result', 'forbidden');
  END IF;
  SELECT * INTO c FROM lms.certificates x WHERE x.tenant_id = p_tenant AND x.id = p_certificate FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF c.status = 'revoked' THEN RETURN jsonb_build_object('result', 'ok', 'replay', true, 'id', c.id); END IF;
  UPDATE lms.certificates SET status = 'revoked', revoked_at = p_now, revoked_by = p_actor, revoke_reason = p_reason,
         pdf_purge_after = CASE WHEN pdf_key IS NOT NULL THEN coalesce(pdf_purge_after, p_now) ELSE pdf_purge_after END,
         pdf_state = CASE WHEN pdf_key IS NULL AND pdf_state IN ('pending', 'failed') THEN 'none' ELSE pdf_state END
   WHERE id = c.id;
  -- the reason is private to administrators (like an accommodation's): it is in the row, never in the audit entry
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  VALUES (lms.uuid_v7(), p_tenant, p_actor, 'certificate.revoked', 'certificate', c.id::text,
          jsonb_build_object('programId', c.program_id, 'membershipId', c.membership_id, 'before', jsonb_build_object('status', c.status),
                             'after', jsonb_build_object('status', 'revoked')));
  RETURN jsonb_build_object('result', 'ok', 'id', c.id);
END
$$;
REVOKE ALL ON FUNCTION lms.certificate_revoke(uuid, uuid, uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_revoke(uuid, uuid, uuid, text, timestamptz) TO lms_app;

-- ---------------------------------------------------------------- public verification: no tenant, no session; the code is the only key
-- Returns what a third party may see, plus the signature material the SERVICE checks (the HTTP answer never carries ids). NULL = no such code.
CREATE FUNCTION lms.certificate_verify(p_code text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
  SELECT jsonb_build_object(
           'status', c.status, 'level', c.level, 'issuedAt', c.issued_at, 'revokedAt', c.revoked_at,
           'holder', mi.display_name,
           'program', p.title,
           'college', coalesce(NULLIF(btrim(s.value ->> 'displayName'), ''), t.name),
           'percent', CASE WHEN p.show_scores_in_verification AND e.overall_den > 0 THEN lms.round_frac(e.overall_num * 100, e.overall_den, 'half_up', 1) END,
           'signature', c.signature, 'tenantId', c.tenant_id, 'programId', c.program_id, 'membershipId', c.membership_id,
           'evaluationId', c.evaluation_id, 'code', c.code)
    FROM lms.certificates c
    JOIN lms.tenants t ON t.id = c.tenant_id
    JOIN lms.training_programs p ON p.tenant_id = c.tenant_id AND p.id = c.program_id
    JOIN lms.program_evaluations e ON e.tenant_id = c.tenant_id AND e.id = c.evaluation_id
    JOIN lms.member_identity mi ON mi.tenant_id = c.tenant_id AND mi.membership_id = c.membership_id
    LEFT JOIN lms.tenant_settings s ON s.tenant_id = c.tenant_id AND s.key = 'branding'
   WHERE c.code = p_code
$$;
REVOKE ALL ON FUNCTION lms.certificate_verify(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_verify(text) TO lms_app;

-- ---------------------------------------------------------------- the PDF job
CREATE FUNCTION lms.certificate_pdf_claim(p_tenant uuid, p_id uuid, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  c lms.certificates;
  r jsonb;
BEGIN
  SELECT * INTO c FROM lms.certificates x WHERE x.tenant_id = p_tenant AND x.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF c.status <> 'issued' THEN RETURN jsonb_build_object('result', 'skip', 'status', c.status); END IF;
  IF c.pdf_state = 'purged' OR c.pdf_purge_after IS NOT NULL THEN RETURN jsonb_build_object('result', 'skip', 'status', 'purged'); END IF;
  SELECT jsonb_build_object('result', 'ok', 'code', c.code, 'level', c.level, 'issuedAt', c.issued_at, 'holder', mi.display_name, 'erased', mi.erased, 'tz', lms.tenant_tz(p_tenant),
                            'program', p.title, 'college', coalesce(NULLIF(btrim(s.value ->> 'displayName'), ''), t.name),
                            'percent', CASE WHEN p.show_scores_in_verification AND e.overall_den > 0 THEN lms.round_frac(e.overall_num * 100, e.overall_den, 'half_up', 1) END)
    INTO r
    FROM lms.tenants t
    JOIN lms.training_programs p ON p.tenant_id = c.tenant_id AND p.id = c.program_id
    JOIN lms.program_evaluations e ON e.tenant_id = c.tenant_id AND e.id = c.evaluation_id
    JOIN lms.member_identity mi ON mi.tenant_id = c.tenant_id AND mi.membership_id = c.membership_id
    LEFT JOIN lms.tenant_settings s ON s.tenant_id = c.tenant_id AND s.key = 'branding'
   WHERE t.id = c.tenant_id;
  IF (r ->> 'erased')::boolean THEN RETURN jsonb_build_object('result', 'skip', 'status', 'erased'); END IF;
  RETURN r;
END
$$;
REVOKE ALL ON FUNCTION lms.certificate_pdf_claim(uuid, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_pdf_claim(uuid, uuid, timestamptz) TO lms_app;

-- the object is written; if the person was erased (or the certificate revoked) while it was being made, the object must go again ('discard')
CREATE FUNCTION lms.certificate_pdf_finish(p_tenant uuid, p_id uuid, p_key text, p_size bigint, p_sha256 text, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  c lms.certificates;
  v_erased boolean;
BEGIN
  SELECT * INTO c FROM lms.certificates x WHERE x.tenant_id = p_tenant AND x.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'discard'); END IF;
  SELECT mi.erased INTO v_erased FROM lms.member_identity mi WHERE mi.tenant_id = p_tenant AND mi.membership_id = c.membership_id;
  IF c.status <> 'issued' OR coalesce(v_erased, true) OR c.pdf_purge_after IS NOT NULL THEN
    UPDATE lms.certificates SET pdf_key = p_key, pdf_purge_after = coalesce(pdf_purge_after, p_now) WHERE id = c.id;
    RETURN jsonb_build_object('result', 'discard');
  END IF;
  UPDATE lms.certificates SET pdf_state = 'ready', pdf_key = p_key, pdf_size = p_size, pdf_sha256 = p_sha256, pdf_generated_at = p_now WHERE id = c.id;
  RETURN jsonb_build_object('result', 'ok');
END
$$;
REVOKE ALL ON FUNCTION lms.certificate_pdf_finish(uuid, uuid, text, bigint, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_pdf_finish(uuid, uuid, text, bigint, text, timestamptz) TO lms_app;

CREATE FUNCTION lms.certificate_pdf_fail(p_tenant uuid, p_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$ UPDATE lms.certificates SET pdf_state = 'failed' WHERE tenant_id = p_tenant AND id = p_id AND pdf_state IN ('pending', 'none', 'failed') AND status = 'issued' $$;
REVOKE ALL ON FUNCTION lms.certificate_pdf_fail(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_pdf_fail(uuid, uuid) TO lms_app;

-- a (re)generation request: only an issued certificate whose holder is not erased; at most one job per five minutes (a singleton key is never
-- released while its job row exists, so the key carries the time slot)
CREATE FUNCTION lms.certificate_pdf_request(p_tenant uuid, p_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  c lms.certificates;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM lms.tenant_memberships m WHERE m.tenant_id = p_tenant AND m.user_id = p_actor AND m.role = 'institution_admin' AND m.status = 'active') THEN
    RETURN jsonb_build_object('result', 'forbidden');
  END IF;
  SELECT * INTO c FROM lms.certificates x WHERE x.tenant_id = p_tenant AND x.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF c.status <> 'issued' THEN RETURN jsonb_build_object('result', 'not_issued', 'status', c.status); END IF;
  IF c.pdf_purge_after IS NOT NULL OR c.pdf_state = 'purged' THEN RETURN jsonb_build_object('result', 'erased'); END IF;
  UPDATE lms.certificates SET pdf_state = 'pending' WHERE id = c.id;
  INSERT INTO lms.jobs (id, queue, tenant_id, payload, max_attempts, singleton_key)
  VALUES (lms.uuid_v7(), 'certificates.pdf', p_tenant, jsonb_build_object('certificateId', c.id), 5, 'certificates.pdf:' || c.id::text || ':' || floor(extract(epoch FROM clock_timestamp()) / 300)::bigint::text)
  ON CONFLICT DO NOTHING;
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  VALUES (lms.uuid_v7(), p_tenant, p_actor, 'certificate.pdf_requested', 'certificate', c.id::text, '{}'::jsonb);
  RETURN jsonb_build_object('result', 'ok', 'id', c.id);
END
$$;
REVOKE ALL ON FUNCTION lms.certificate_pdf_request(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_pdf_request(uuid, uuid, uuid) TO lms_app;

-- ---------------------------------------------------------------- the purge of PDF objects (erasure, revocation): delete the object, then clear the key
CREATE FUNCTION lms.certificate_pdf_purge_claim(p_now timestamptz, p_limit integer)
RETURNS TABLE (r_tenant_id uuid, r_id uuid, r_key text)
LANGUAGE sql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  SELECT c.tenant_id, c.id, c.pdf_key FROM lms.certificates c
   WHERE c.pdf_key IS NOT NULL AND c.pdf_purge_after IS NOT NULL AND c.pdf_purge_after <= p_now
   ORDER BY c.pdf_purge_after, c.id LIMIT least(greatest(p_limit, 1), 500)
$$;
REVOKE ALL ON FUNCTION lms.certificate_pdf_purge_claim(timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_pdf_purge_claim(timestamptz, integer) TO lms_app;

CREATE FUNCTION lms.certificate_pdf_purge_done(p_tenant uuid, p_id uuid, p_key text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$ UPDATE lms.certificates SET pdf_key = NULL, pdf_size = NULL, pdf_sha256 = NULL, pdf_state = 'purged'
       WHERE tenant_id = p_tenant AND id = p_id AND pdf_key = p_key $$;
REVOKE ALL ON FUNCTION lms.certificate_pdf_purge_done(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_pdf_purge_done(uuid, uuid, text) TO lms_app;

-- ---------------------------------------------------------------- erasure: the PDF carries the real name, so it is scheduled for deletion at once
-- (the record itself is kept as the academic record; the name it shows is the pseudonym of lms.member_identity)
CREATE FUNCTION lms.certificates_schedule_pdf_purge()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'membership_display_overrides' THEN
    UPDATE lms.certificates c SET pdf_purge_after = coalesce(c.pdf_purge_after, clock_timestamp())
     WHERE c.tenant_id = NEW.tenant_id AND c.membership_id = NEW.membership_id AND c.pdf_key IS NOT NULL;
    UPDATE lms.certificates c SET pdf_state = 'purged'
     WHERE c.tenant_id = NEW.tenant_id AND c.membership_id = NEW.membership_id AND c.pdf_key IS NULL AND c.pdf_state <> 'purged';
  ELSE
    UPDATE lms.certificates c SET pdf_purge_after = coalesce(c.pdf_purge_after, clock_timestamp())
      FROM lms.tenant_memberships m
     WHERE m.user_id = NEW.id AND c.tenant_id = m.tenant_id AND c.membership_id = m.id AND c.pdf_key IS NOT NULL;
    UPDATE lms.certificates c SET pdf_state = 'purged'
      FROM lms.tenant_memberships m
     WHERE m.user_id = NEW.id AND c.tenant_id = m.tenant_id AND c.membership_id = m.id AND c.pdf_key IS NULL AND c.pdf_state <> 'purged';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION lms.certificates_schedule_pdf_purge() FROM PUBLIC;
CREATE TRIGGER certificates_pdf_purge_override AFTER INSERT ON lms.membership_display_overrides
  FOR EACH ROW EXECUTE FUNCTION lms.certificates_schedule_pdf_purge();
CREATE TRIGGER certificates_pdf_purge_account AFTER UPDATE OF erased_at ON lms.users
  FOR EACH ROW WHEN (OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL) EXECUTE FUNCTION lms.certificates_schedule_pdf_purge();
