-- Part E, stage 3: a revocation survives a restore of an older backup. Without this, restoring a backup taken before a revocation would make
-- the public check answer "valid" again. Like an erasure, every revocation is written to the ledger OUTSIDE the database (ids and the instant
-- only: the reason is free text and is not written) and `pnpm privacy:reapply-erasures` revokes it again after a restore.

-- when the entry reached the ledger; NULL = still owed. The immutability guard covers the record's own fields and the revocation, not this.
ALTER TABLE lms.certificates ADD COLUMN revocation_ledger_at timestamptz;
CREATE INDEX certificates_unledgered_idx ON lms.certificates (revoked_at)
  WHERE status = 'revoked' AND revocation_ledger_at IS NULL;

-- the worker has no tenant context, so these are definer functions; ids and the instant only
CREATE FUNCTION lms.certificate_revocations_unledgered(p_limit integer)
RETURNS TABLE (r_tenant_id uuid, r_id uuid, r_revoked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
  SELECT c.tenant_id, c.id, c.revoked_at FROM lms.certificates c
   WHERE c.status = 'revoked' AND c.revocation_ledger_at IS NULL
   ORDER BY c.revoked_at LIMIT least(greatest(p_limit, 1), 1000)
$$;
REVOKE ALL ON FUNCTION lms.certificate_revocations_unledgered(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_revocations_unledgered(integer) TO lms_app;

CREATE FUNCTION lms.certificate_revocations_ledgered(p_ids uuid[], p_now timestamptz)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
  UPDATE lms.certificates SET revocation_ledger_at = p_now
   WHERE id = ANY (p_ids) AND status = 'revoked' AND revocation_ledger_at IS NULL
$$;
REVOKE ALL ON FUNCTION lms.certificate_revocations_ledgered(uuid[], timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_revocations_ledgered(uuid[], timestamptz) TO lms_app;

-- after a restore: 'reapplied' | 'already' | 'nothing' (the restored database does not have this certificate)
CREATE FUNCTION lms.certificate_revocation_reapply(p_tenant uuid, p_certificate uuid, p_revoked_at timestamptz, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  c lms.certificates;
BEGIN
  SELECT * INTO c FROM lms.certificates x WHERE x.tenant_id = p_tenant AND x.id = p_certificate FOR UPDATE;
  IF NOT FOUND THEN RETURN 'nothing'; END IF;
  IF c.status = 'revoked' THEN RETURN 'already'; END IF;
  UPDATE lms.certificates SET status = 'revoked', revoked_at = p_revoked_at,
         revoke_reason = 'Revoked again after a restore of an older backup; the reason given at the time was not kept outside the database.',
         revocation_ledger_at = p_now,
         pdf_purge_after = CASE WHEN pdf_key IS NOT NULL THEN coalesce(pdf_purge_after, p_now) ELSE pdf_purge_after END,
         pdf_state = CASE WHEN pdf_key IS NULL AND pdf_state IN ('pending', 'failed') THEN 'none' ELSE pdf_state END
   WHERE id = c.id;
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  VALUES (lms.uuid_v7(), p_tenant, NULL, 'certificate.revoked_after_restore', 'certificate', c.id::text,
          jsonb_build_object('programId', c.program_id, 'membershipId', c.membership_id, 'before', jsonb_build_object('status', c.status),
                             'after', jsonb_build_object('status', 'revoked')));
  RETURN 'reapplied';
END
$$;
REVOKE ALL ON FUNCTION lms.certificate_revocation_reapply(uuid, uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.certificate_revocation_reapply(uuid, uuid, timestamptz, timestamptz) TO lms_app;
