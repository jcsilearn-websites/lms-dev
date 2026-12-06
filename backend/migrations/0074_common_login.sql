-- Common login (docs/adr/0027-common-login.md): one sign-in page on the main address, then a one-time handoff to the college host.
-- Rules kept by every function here (CLAUDE.md):
--   * a change and its audit row are ONE function (the audit row of the common host is on the platform log, like the admin host's;
--     the audit row of a college is written in that college's log, in the same call as the change);
--   * LOCK ORDER: user_credentials -> user_mfa -> challenge -> ticket / handoff code -> sessions (the order of 0070 / 0072);
--   * every time decision takes p_now;
--   * an attempt is CHARGED (and audited) before it is checked (the code functions are copies of 0072's, with the other purpose).
-- No session is created on the common host. After the password and any second step a TICKET exists (10 minutes, single use, cookie
-- on the common host only); choosing a college turns it into a HANDOFF CODE (60 seconds, single use, bound to user, college and a
-- nonce); the college host exchanges the code for a normal session in one transaction.

-- ------------------------------------------------------------------ storage (global, no tenant, no policy and no grant for lms_app)
CREATE TABLE lms.auth_common_tickets (
  id uuid PRIMARY KEY,
  token_hash bytea NOT NULL CHECK (octet_length(token_hash) = 32),
  user_id uuid NOT NULL REFERENCES lms.users (id) ON DELETE CASCADE,
  mfa_verified_at timestamptz,                    -- NULL: the person has no second factor (and needs none)
  ip inet,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CONSTRAINT auth_common_tickets_token_hash_key UNIQUE (token_hash)
);
CREATE INDEX auth_common_tickets_user_idx ON lms.auth_common_tickets (user_id);
CREATE INDEX auth_common_tickets_expires_idx ON lms.auth_common_tickets (expires_at);

CREATE TABLE lms.auth_handoff_codes (
  id uuid PRIMARY KEY,
  code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),    -- SHA-256 of the code in the redirect URL (never stored)
  nonce_hash bytea NOT NULL CHECK (octet_length(nonce_hash) = 32),  -- SHA-256 of the nonce in the URL fragment (never sent to a server)
  user_id uuid NOT NULL REFERENCES lms.users (id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  mfa_verified_at timestamptz,                    -- carried onto the session so that step-up behaves as after a normal sign-in
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CONSTRAINT auth_handoff_codes_code_hash_key UNIQUE (code_hash)
);
CREATE INDEX auth_handoff_codes_user_idx ON lms.auth_handoff_codes (user_id);
CREATE INDEX auth_handoff_codes_tenant_idx ON lms.auth_handoff_codes (tenant_id);
CREATE INDEX auth_handoff_codes_expires_idx ON lms.auth_handoff_codes (expires_at);

ALTER TABLE lms.auth_common_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.auth_common_tickets FORCE ROW LEVEL SECURITY;
ALTER TABLE lms.auth_handoff_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.auth_handoff_codes FORCE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    FOREACH t IN ARRAY ARRAY['auth_common_tickets', 'auth_handoff_codes'] LOOP
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END LOOP;
  END IF;
END
$$;

CREATE TRIGGER auth_common_tickets_erased_guard BEFORE INSERT ON lms.auth_common_tickets
  FOR EACH ROW EXECUTE FUNCTION lms.guard_erased_user();
CREATE TRIGGER auth_handoff_codes_erased_guard BEFORE INSERT ON lms.auth_handoff_codes
  FOR EACH ROW EXECUTE FUNCTION lms.guard_erased_user();

-- a second-step challenge of the common host has its OWN purpose: every function of 0070 / 0072 checks purpose = 'verify' (or
-- 'enrol'), so a common challenge can never be used on a college or on the admin host, and the other way round
ALTER TABLE lms.auth_mfa_challenges DROP CONSTRAINT auth_mfa_challenges_purpose_check;
ALTER TABLE lms.auth_mfa_challenges ADD CONSTRAINT auth_mfa_challenges_purpose_check
  CHECK (purpose IN ('verify', 'enrol', 'replace', 'common_verify'));

-- ------------------------------------------------------------------ helpers (no grant)
-- May this person sign in on the common host at all? Not a platform administrator (they sign in on the admin host only) and not erased.
CREATE FUNCTION lms.common_may_sign_in(p_user uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM lms.users u WHERE u.id = p_user AND NOT u.is_platform_admin AND u.erased_at IS NULL)
$$;
REVOKE ALL ON FUNCTION lms.common_may_sign_in(uuid) FROM PUBLIC;

-- The college whose administrator the person is (the oldest membership that is active, in an active college): where an
-- administrator who has no second factor yet is sent the enrolment link. NULL = an administrator nowhere.
CREATE FUNCTION lms.common_admin_tenant(p_user uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  SELECT m.tenant_id
    FROM lms.tenant_memberships m JOIN lms.tenants t ON t.id = m.tenant_id AND t.status = 'active'
   WHERE m.user_id = p_user AND m.status = 'active' AND m.role = 'institution_admin'
   ORDER BY m.created_at, m.id
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION lms.common_admin_tenant(uuid) FROM PUBLIC;

-- After the right password: the verdict is re-read under the credential row lock (as mfa_password_accepted does), the person may sign
-- in here, and the password failures are cleared. false = no (the caller answers like a wrong password).
CREATE FUNCTION lms.common_password_accepted(p_user uuid)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_locked timestamptz;
BEGIN
  SELECT c.locked_until INTO v_locked FROM lms.user_credentials c WHERE c.user_id = p_user FOR UPDATE;
  IF NOT FOUND OR (v_locked IS NOT NULL AND v_locked > now()) THEN RETURN false; END IF;
  IF NOT lms.common_may_sign_in(p_user) THEN RETURN false; END IF;
  UPDATE lms.user_credentials c SET failed_attempts = 0, locked_until = NULL, updated_at = now()
   WHERE c.user_id = p_user AND (c.failed_attempts <> 0 OR c.locked_until IS NOT NULL);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION lms.common_password_accepted(uuid) FROM PUBLIC;

CREATE FUNCTION lms.common_ticket_insert(
  p_id uuid, p_token_hash bytea, p_user uuid, p_mfa_verified_at timestamptz, p_ttl_seconds integer, p_ip inet, p_now timestamptz
)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  INSERT INTO lms.auth_common_tickets (id, token_hash, user_id, mfa_verified_at, ip, created_at, expires_at)
  VALUES (p_id, p_token_hash, p_user, p_mfa_verified_at, p_ip, p_now, p_now + make_interval(secs => p_ttl_seconds))
$$;
REVOKE ALL ON FUNCTION lms.common_ticket_insert(uuid, bytea, uuid, timestamptz, integer, inet, timestamptz) FROM PUBLIC;

-- ------------------------------------------------------------------ step 1: the password
-- Same shape as auth_login_begin, for the common host: no college. It also says where an administrator without a factor enrols.
CREATE FUNCTION lms.common_login_begin(p_email text)
RETURNS TABLE (
  r_user_id uuid, r_password_hash text, r_locked_until timestamptz, r_is_platform_admin boolean,
  r_mfa_enrolled boolean, r_admin_tenant uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  SELECT u.id, c.password_hash, c.locked_until, u.is_platform_admin, (f.user_id IS NOT NULL),
         CASE WHEN u.id IS NULL THEN NULL ELSE lms.common_admin_tenant(u.id) END
  FROM (SELECT 1) one
  LEFT JOIN lms.users u ON u.email = lower(btrim(p_email))
  LEFT JOIN lms.user_credentials c ON c.user_id = u.id
  LEFT JOIN lms.user_mfa f ON f.user_id = u.id
$$;
REVOKE ALL ON FUNCTION lms.common_login_begin(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_login_begin(text) TO lms_app;

-- The person needs no second step: the ticket. Refused (false, nothing written) for an enrolled person and, while enforcement is on,
-- for an administrator of a college: the database says so even if the application forgot.
CREATE FUNCTION lms.common_ticket_direct(
  p_id uuid, p_token_hash bytea, p_user uuid, p_ttl_seconds integer, p_ip inet, p_audit_id uuid, p_require_mfa boolean,
  p_now timestamptz
)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  IF NOT lms.common_password_accepted(p_user) THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM lms.user_mfa f WHERE f.user_id = p_user)
     OR (p_require_mfa AND lms.common_admin_tenant(p_user) IS NOT NULL) THEN
    RETURN false;
  END IF;
  PERFORM lms.common_ticket_insert(p_id, p_token_hash, p_user, NULL, p_ttl_seconds, p_ip, p_now);
  PERFORM lms.mfa_audit(p_audit_id, NULL, p_user, 'auth.common_login_succeeded', '{}'::jsonb, p_ip);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION lms.common_ticket_direct(uuid, bytea, uuid, integer, inet, uuid, boolean, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_ticket_direct(uuid, bytea, uuid, integer, inet, uuid, boolean, timestamptz) TO lms_app;

-- An enrolled person: a challenge (no ticket yet).
CREATE FUNCTION lms.common_challenge_create(
  p_id uuid, p_token_hash bytea, p_user uuid, p_ttl_seconds integer, p_ip inet, p_user_agent text, p_audit_id uuid, p_now timestamptz
)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  IF NOT lms.common_password_accepted(p_user) THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM lms.user_mfa f WHERE f.user_id = p_user) THEN RETURN false; END IF;
  INSERT INTO lms.auth_mfa_challenges (id, token_hash, user_id, tenant_id, purpose, ip, user_agent, created_at, expires_at)
  VALUES (p_id, p_token_hash, p_user, NULL, 'common_verify', p_ip, left(p_user_agent, 512), p_now,
          p_now + make_interval(secs => p_ttl_seconds));
  PERFORM lms.mfa_audit(p_audit_id, NULL, p_user, 'auth.mfa_challenged', jsonb_build_object('via', 'common_login'), p_ip);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION lms.common_challenge_create(uuid, bytea, uuid, integer, inet, text, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_challenge_create(uuid, bytea, uuid, integer, inet, text, uuid, timestamptz) TO lms_app;

-- An administrator who must enrol and has not: the enrolment link of the college where they are an administrator (a college host
-- page; they are signed in there once they have enrolled). No ticket, no challenge.
CREATE FUNCTION lms.common_enrol_link_requested(p_user uuid, p_key text, p_audit_id uuid, p_ip inet)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  IF NOT lms.common_password_accepted(p_user) THEN RETURN false; END IF;
  v_tenant := lms.common_admin_tenant(p_user);
  IF v_tenant IS NULL OR EXISTS (SELECT 1 FROM lms.user_mfa f WHERE f.user_id = p_user) THEN RETURN false; END IF;
  PERFORM lms.email_enqueue_security(v_tenant, p_user, 'mfa_enrol', '{}'::jsonb, p_key);
  PERFORM lms.mfa_audit(p_audit_id, v_tenant, p_user, 'auth.mfa_enrol_link_requested', jsonb_build_object('via', 'common_login'), p_ip);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION lms.common_enrol_link_requested(uuid, text, uuid, inet) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_enrol_link_requested(uuid, text, uuid, inet) TO lms_app;

-- ------------------------------------------------------------------ step 2: the code (copies of 0072's, other purpose, no session)
CREATE FUNCTION lms.common_totp_attempt(
  p_challenge_hash bytea, p_max_per_challenge integer, p_ip inet, p_audit_id uuid, p_lock_audit_id uuid, p_now timestamptz
)
RETURNS TABLE (r_status text, r_user_id uuid, r_ciphertext bytea, r_nonce bytea, r_key_id text, r_retry_after integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_user uuid;
  f lms.user_mfa%ROWTYPE;
  c lms.auth_mfa_challenges%ROWTYPE;
  v_wait integer;
BEGIN
  SELECT x.user_id INTO v_user FROM lms.auth_mfa_challenges x WHERE x.token_hash = p_challenge_hash;
  PERFORM 1 FROM lms.user_credentials uc WHERE uc.user_id = v_user FOR NO KEY UPDATE;
  SELECT m.* INTO f FROM lms.user_mfa m WHERE m.user_id = v_user FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid, NULL::bytea, NULL::bytea, NULL::text, 0;
    RETURN;
  END IF;
  SELECT x.* INTO c FROM lms.auth_mfa_challenges x WHERE x.token_hash = p_challenge_hash FOR UPDATE;
  IF c.purpose <> 'common_verify' OR c.tenant_id IS NOT NULL OR c.used_at IS NOT NULL OR c.expires_at <= p_now
     OR c.totp_attempts >= p_max_per_challenge THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid, NULL::bytea, NULL::bytea, NULL::text, 0;
    RETURN;
  END IF;
  v_wait := lms.mfa_totp_charge(f.user_id, NULL, p_ip, p_lock_audit_id, p_now);
  IF v_wait IS NOT NULL THEN
    RETURN QUERY SELECT 'locked'::text, NULL::uuid, NULL::bytea, NULL::bytea, NULL::text, v_wait;
    RETURN;
  END IF;
  UPDATE lms.auth_mfa_challenges x SET totp_attempts = x.totp_attempts + 1 WHERE x.id = c.id;
  PERFORM lms.mfa_audit(p_audit_id, NULL, f.user_id, 'auth.mfa_attempt', jsonb_build_object('method', 'totp', 'via', 'common_login'), p_ip);
  RETURN QUERY SELECT 'ok'::text, f.user_id, f.secret_ciphertext, f.secret_nonce, f.key_id, 0;
END
$$;
REVOKE ALL ON FUNCTION lms.common_totp_attempt(bytea, integer, inet, uuid, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_totp_attempt(bytea, integer, inet, uuid, uuid, timestamptz) TO lms_app;

CREATE FUNCTION lms.common_totp_accept(
  p_challenge_hash bytea, p_step bigint, p_ticket_id uuid, p_ticket_hash bytea, p_ticket_ttl_seconds integer, p_ip inet,
  p_audit_id uuid, p_now timestamptz
)
RETURNS TABLE (r_status text, r_user_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_user uuid;
  v_reset uuid;
  f lms.user_mfa%ROWTYPE;
  c lms.auth_mfa_challenges%ROWTYPE;
BEGIN
  SELECT x.user_id INTO v_user FROM lms.auth_mfa_challenges x WHERE x.token_hash = p_challenge_hash;
  v_reset := lms.mfa_reset_lock(v_user);
  PERFORM 1 FROM lms.user_credentials uc WHERE uc.user_id = v_user FOR NO KEY UPDATE;
  SELECT m.* INTO f FROM lms.user_mfa m WHERE m.user_id = v_user FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid;
    RETURN;
  END IF;
  SELECT x.* INTO c FROM lms.auth_mfa_challenges x WHERE x.token_hash = p_challenge_hash FOR UPDATE;
  IF c.purpose <> 'common_verify' OR c.tenant_id IS NOT NULL OR c.used_at IS NOT NULL OR c.expires_at <= p_now
     OR NOT lms.common_may_sign_in(f.user_id) THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid;
    RETURN;
  END IF;
  IF p_step <= f.last_used_step THEN
    RETURN QUERY SELECT 'replayed'::text, NULL::uuid;
    RETURN;
  END IF;
  PERFORM lms.common_ticket_insert(p_ticket_id, p_ticket_hash, f.user_id, p_now, p_ticket_ttl_seconds, p_ip, p_now);
  UPDATE lms.user_mfa m
     SET last_used_step = p_step, totp_failures = 0, totp_locked_until = NULL, totp_lock_reported = false, updated_at = p_now
   WHERE m.user_id = f.user_id;
  UPDATE lms.auth_mfa_challenges x SET used_at = p_now WHERE x.id = c.id;
  PERFORM lms.mfa_audit(p_audit_id, NULL, f.user_id, 'auth.common_login_succeeded', jsonb_build_object('mfa', 'totp'), p_ip);
  PERFORM lms.mfa_reset_cancel_by_subject(v_reset, f.user_id, 'subject_signed_in', p_ip, p_now);
  RETURN QUERY SELECT 'ok'::text, f.user_id;
END
$$;
REVOKE ALL ON FUNCTION lms.common_totp_accept(bytea, bigint, uuid, bytea, integer, inet, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_totp_accept(bytea, bigint, uuid, bytea, integer, inet, uuid, timestamptz) TO lms_app;

CREATE FUNCTION lms.common_recovery_use(
  p_challenge_hash bytea, p_hashes bytea[], p_key_ids text[], p_max_per_challenge integer,
  p_ticket_id uuid, p_ticket_hash bytea, p_ticket_ttl_seconds integer, p_ip inet,
  p_audit_id uuid, p_login_audit_id uuid, p_now timestamptz
)
RETURNS TABLE (r_status text, r_user_id uuid, r_retry_after integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_user uuid;
  v_reset uuid;
  c lms.auth_mfa_challenges%ROWTYPE;
  k record;
BEGIN
  SELECT x.user_id INTO v_user FROM lms.auth_mfa_challenges x WHERE x.token_hash = p_challenge_hash;
  v_reset := lms.mfa_reset_lock(v_user);
  PERFORM 1 FROM lms.user_credentials uc WHERE uc.user_id = v_user FOR NO KEY UPDATE;
  PERFORM 1 FROM lms.user_mfa m WHERE m.user_id = v_user FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid, 0;
    RETURN;
  END IF;
  SELECT x.* INTO c FROM lms.auth_mfa_challenges x WHERE x.token_hash = p_challenge_hash FOR UPDATE;
  IF c.purpose <> 'common_verify' OR c.tenant_id IS NOT NULL OR c.used_at IS NOT NULL OR c.expires_at <= p_now
     OR c.recovery_attempts >= p_max_per_challenge OR NOT lms.common_may_sign_in(v_user) THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid, 0;
    RETURN;
  END IF;
  SELECT * INTO k FROM lms.mfa_recovery_consume(v_user, p_hashes, p_key_ids, p_now);
  IF k.r_status = 'locked' THEN
    RETURN QUERY SELECT 'locked'::text, NULL::uuid, k.r_retry_after;
    RETURN;
  END IF;
  UPDATE lms.auth_mfa_challenges x SET recovery_attempts = x.recovery_attempts + 1 WHERE x.id = c.id;
  IF k.r_status = 'wrong' THEN
    PERFORM lms.mfa_audit(p_audit_id, NULL, v_user, 'auth.mfa_failed', jsonb_build_object('method', 'recovery', 'via', 'common_login'), p_ip);
    RETURN QUERY SELECT 'wrong'::text, NULL::uuid, 0;
    RETURN;
  END IF;
  PERFORM lms.common_ticket_insert(p_ticket_id, p_ticket_hash, v_user, p_now, p_ticket_ttl_seconds, p_ip, p_now);
  UPDATE lms.auth_mfa_challenges x SET used_at = p_now WHERE x.id = c.id;
  PERFORM lms.mfa_audit(p_audit_id, NULL, v_user, 'auth.mfa_recovery_used', jsonb_build_object('remaining', k.r_remaining), p_ip);
  PERFORM lms.mfa_audit(p_login_audit_id, NULL, v_user, 'auth.common_login_succeeded', jsonb_build_object('mfa', 'recovery'), p_ip);
  PERFORM lms.email_enqueue_security(NULL, v_user, 'mfa_recovery_used',
                                     jsonb_build_object('remaining', k.r_remaining), 'mfa-recovery:' || p_audit_id);
  PERFORM lms.mfa_reset_cancel_by_subject(v_reset, v_user, 'subject_signed_in', p_ip, p_now);
  RETURN QUERY SELECT 'ok'::text, v_user, 0;
END
$$;
REVOKE ALL ON FUNCTION lms.common_recovery_use(bytea, bytea[], text[], integer, uuid, bytea, integer, inet, uuid, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_recovery_use(bytea, bytea[], text[], integer, uuid, bytea, integer, inet, uuid, uuid, timestamptz) TO lms_app;

-- ------------------------------------------------------------------ step 3: which colleges, and the choice
-- The colleges a person with a LIVE ticket may enter: ACTIVE memberships in ACTIVE colleges (pending, suspended and removed members
-- may not enter). No row = the ticket is not live; one row with a NULL college = a live ticket and no college.
CREATE FUNCTION lms.common_colleges(p_ticket_hash bytea, p_now timestamptz)
RETURNS TABLE (r_tenant_id uuid, r_slug text, r_name text, r_branding jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
  SELECT x.tenant_id, x.slug, x.name, x.branding
    FROM lms.auth_common_tickets k
    LEFT JOIN LATERAL (
      SELECT t.id AS tenant_id, t.slug, t.name, s.value AS branding
        FROM lms.tenant_memberships m
        JOIN lms.tenants t ON t.id = m.tenant_id AND t.status = 'active'
        LEFT JOIN lms.tenant_settings s ON s.tenant_id = t.id AND s.key = 'branding'
       WHERE m.user_id = k.user_id AND m.status = 'active'
       ORDER BY t.name, t.id
       LIMIT 100
    ) x ON true
   WHERE k.token_hash = p_ticket_hash AND k.used_at IS NULL AND k.expires_at > p_now
$$;
REVOKE ALL ON FUNCTION lms.common_colleges(bytea, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_colleges(bytea, timestamptz) TO lms_app;

-- The choice: the ticket is used up, a handoff code exists and the college's audit log says so: ONE call. 'invalid' = the ticket is not
-- live; 'denied' = the person may not enter that college (nothing written, the ticket stays: they may choose another).
CREATE FUNCTION lms.common_choose(
  p_ticket_hash bytea, p_tenant uuid, p_code_id uuid, p_code_hash bytea, p_nonce_hash bytea, p_ttl_seconds integer, p_ip inet,
  p_audit_id uuid, p_require_mfa boolean, p_now timestamptz
)
RETURNS TABLE (r_status text, r_slug text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  k lms.auth_common_tickets%ROWTYPE;
  v_slug text;
BEGIN
  SELECT x.* INTO k FROM lms.auth_common_tickets x WHERE x.token_hash = p_ticket_hash FOR UPDATE;
  IF NOT FOUND OR k.used_at IS NOT NULL OR k.expires_at <= p_now THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::text;
    RETURN;
  END IF;
  SELECT t.slug INTO v_slug
    FROM lms.tenant_memberships m JOIN lms.tenants t ON t.id = m.tenant_id AND t.status = 'active'
   WHERE m.tenant_id = p_tenant AND m.user_id = k.user_id AND m.status = 'active';
  IF v_slug IS NULL OR NOT lms.common_may_sign_in(k.user_id)
     OR (k.mfa_verified_at IS NULL
         AND (EXISTS (SELECT 1 FROM lms.user_mfa f WHERE f.user_id = k.user_id)
              OR (p_require_mfa AND lms.mfa_required_here(k.user_id, p_tenant)))) THEN
    RETURN QUERY SELECT 'denied'::text, NULL::text;
    RETURN;
  END IF;
  UPDATE lms.auth_common_tickets x SET used_at = p_now WHERE x.id = k.id;
  INSERT INTO lms.auth_handoff_codes (id, code_hash, nonce_hash, user_id, tenant_id, mfa_verified_at, created_at, expires_at)
  VALUES (p_code_id, p_code_hash, p_nonce_hash, k.user_id, p_tenant, k.mfa_verified_at, p_now,
          p_now + make_interval(secs => p_ttl_seconds));
  PERFORM lms.mfa_audit(p_audit_id, p_tenant, k.user_id, 'auth.handoff_issued',
                        jsonb_build_object('via', 'common_login', 'mfa', k.mfa_verified_at IS NOT NULL), p_ip);
  RETURN QUERY SELECT 'ok'::text, v_slug;
END
$$;
REVOKE ALL ON FUNCTION lms.common_choose(bytea, uuid, uuid, bytea, bytea, integer, inet, uuid, boolean, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.common_choose(bytea, uuid, uuid, bytea, bytea, integer, inet, uuid, boolean, timestamptz) TO lms_app;

-- ------------------------------------------------------------------ step 4: the college host exchanges the code for a session
-- Called on the college host with ITS tenant. Every refusal is the same 'invalid' (no oracle): unknown, used, expired, another
-- college's code, a wrong nonce, a locked or erased account, a membership that is no longer active, a factor that was not used.
-- A refusal because of the code itself (unknown / used / expired / wrong college / wrong nonce) writes nothing and does NOT use the
-- code up (a stranger who holds only a code cannot burn it). Success: the code is used up, the session exists and the audit rows
-- are written, in this one call; two exchanges of one code at once serialise on the code row and exactly one gets a session.
CREATE FUNCTION lms.auth_handoff_exchange(
  p_code_hash bytea, p_nonce_hash bytea, p_tenant uuid, p_session_id uuid, p_token_hash bytea, p_idle_seconds integer,
  p_absolute_seconds integer, p_ip inet, p_user_agent text, p_audit_id uuid, p_login_audit_id uuid, p_require_mfa boolean,
  p_now timestamptz
)
RETURNS TABLE (r_status text, r_user_id uuid, r_email text, r_display_name text, r_role text, r_is_platform_admin boolean,
               r_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_user uuid;
  v_locked timestamptz;
  v_hash text;
  c lms.auth_handoff_codes%ROWTYPE;
  s record;
BEGIN
  SELECT x.user_id INTO v_user FROM lms.auth_handoff_codes x WHERE x.code_hash = p_code_hash;
  IF v_user IS NULL THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::boolean, NULL::timestamptz;
    RETURN;
  END IF;
  -- credentials first (the lock order of every sign-in function); the lock also serialises with a password reset / an erasure
  SELECT uc.locked_until, uc.password_hash INTO v_locked, v_hash FROM lms.user_credentials uc WHERE uc.user_id = v_user FOR NO KEY UPDATE;
  SELECT x.* INTO c FROM lms.auth_handoff_codes x WHERE x.code_hash = p_code_hash FOR UPDATE;
  IF NOT FOUND OR c.used_at IS NOT NULL OR c.expires_at <= p_now OR c.tenant_id IS DISTINCT FROM p_tenant
     OR c.nonce_hash IS DISTINCT FROM p_nonce_hash THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::boolean, NULL::timestamptz;
    RETURN;
  END IF;
  IF v_hash IS NULL OR left(v_hash, 1) = '!' OR (v_locked IS NOT NULL AND v_locked > p_now)
     OR NOT lms.common_may_sign_in(v_user)
     OR (c.mfa_verified_at IS NULL
         AND (EXISTS (SELECT 1 FROM lms.user_mfa f WHERE f.user_id = v_user)
              OR (p_require_mfa AND lms.mfa_required_here(v_user, p_tenant)))) THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::boolean, NULL::timestamptz;
    RETURN;
  END IF;
  SELECT * INTO s FROM lms.session_insert(v_user, p_tenant, p_session_id, p_token_hash, p_idle_seconds, p_absolute_seconds,
                                              p_ip, p_user_agent, c.mfa_verified_at);
  IF NOT FOUND THEN  -- the membership or the college is no longer active
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::boolean, NULL::timestamptz;
    RETURN;
  END IF;
  UPDATE lms.auth_handoff_codes x SET used_at = p_now WHERE x.id = c.id;
  PERFORM lms.mfa_audit(p_audit_id, p_tenant, v_user, 'auth.handoff_exchanged', jsonb_build_object('via', 'common_login'), p_ip);
  PERFORM lms.mfa_audit(p_login_audit_id, p_tenant, v_user, 'auth.login_succeeded',
                        jsonb_build_object('via', 'common_login', 'mfa', c.mfa_verified_at IS NOT NULL), p_ip);
  RETURN QUERY SELECT 'ok'::text, v_user, s.r_email, s.r_display_name, s.r_role, s.r_is_platform_admin, s.r_expires_at;
END
$$;
REVOKE ALL ON FUNCTION lms.auth_handoff_exchange(bytea, bytea, uuid, uuid, bytea, integer, integer, inet, text, uuid, uuid, boolean, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.auth_handoff_exchange(bytea, bytea, uuid, uuid, bytea, integer, integer, inet, text, uuid, uuid, boolean, timestamptz) TO lms_app;

-- ------------------------------------------------------------------ retention: the existing purge also clears these
-- (same function as 0070, same signature and grant): a ticket and a handoff code are gone a day after they expired.
CREATE OR REPLACE FUNCTION lms.auth_purge_mfa_challenges(p_batch integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  v_n integer;
  v_total integer := 0;
BEGIN
  WITH doomed AS (
    SELECT c.id FROM lms.auth_mfa_challenges c
    WHERE c.expires_at < now() - interval '1 day'
    LIMIT LEAST(GREATEST(p_batch, 1), 10000)
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM lms.auth_mfa_challenges c USING doomed d WHERE c.id = d.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_total := v_n;
  WITH doomed AS (
    SELECT k.id FROM lms.auth_common_tickets k
    WHERE k.expires_at < now() - interval '1 day'
    LIMIT LEAST(GREATEST(p_batch, 1), 10000)
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM lms.auth_common_tickets k USING doomed d WHERE k.id = d.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_total := v_total + v_n;
  WITH doomed AS (
    SELECT h.id FROM lms.auth_handoff_codes h
    WHERE h.expires_at < now() - interval '1 day'
    LIMIT LEAST(GREATEST(p_batch, 1), 10000)
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM lms.auth_handoff_codes h USING doomed d WHERE h.id = d.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_total + v_n;
END
$$;
