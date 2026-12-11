-- Step 18: the optional professional details of a member's profile, beside the college-set identity in member_profiles (0012).
-- One row per membership, written by the member themselves (and read by the staff who may see them: the profiles module decides).
-- No sensitive categories (no date of birth, religion, health, government ids, finances): a list of what is NOT collected is in docs/adr/0038.

CREATE TABLE lms.member_profile_details (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  membership_id uuid NOT NULL,
  -- learners
  current_year smallint CHECK (current_year BETWEEN 1 AND 8),
  personal_email text CHECK (personal_email = btrim(personal_email) AND length(personal_email) BETWEEN 3 AND 254 AND personal_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  linkedin_url text CHECK (linkedin_url ~ '^https://[^\s]{4,250}$'),
  github_url text CHECK (github_url ~ '^https://[^\s]{4,250}$'),
  portfolio_url text CHECK (portfolio_url ~ '^https://[^\s]{4,250}$'),
  resume_url text CHECK (resume_url ~ '^https://[^\s]{4,250}$'),
  skills text[] NOT NULL DEFAULT '{}' CHECK (cardinality(skills) <= 15),
  career_goal text CHECK (length(career_goal) BETWEEN 1 AND 200),
  -- faculty and staff
  qualification text CHECK (length(qualification) BETWEEN 1 AND 100),
  specialisation text CHECK (length(specialisation) BETWEEN 1 AND 100),
  years_experience smallint CHECK (years_experience BETWEEN 0 AND 60),
  office_location text CHECK (length(office_location) BETWEEN 1 AND 100),
  office_hours text CHECK (length(office_hours) BETWEEN 1 AND 100),
  research_interests text CHECK (length(research_interests) BETWEEN 1 AND 300),
  orcid text CHECK (orcid ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$'),
  scholar_url text CHECK (scholar_url ~ '^https://[^\s]{4,250}$'),
  -- both
  about text CHECK (length(about) BETWEEN 1 AND 1000),
  -- the personal phone and e-mail are shown to staff only while this is on (the default); they are never shown to other learners
  visible_to_staff boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, membership_id),
  -- history never cascades from a membership (the membership is soft-removed, never deleted)
  CONSTRAINT member_profile_details_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);

ALTER TABLE lms.member_profile_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.member_profile_details FORCE ROW LEVEL SECURITY;
CREATE POLICY member_profile_details_all ON lms.member_profile_details FOR ALL TO lms_app
  USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    EXECUTE format('CREATE POLICY owner_all ON lms.member_profile_details FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
  END IF;
END
$$;
-- the app has no DELETE: a person's details leave only through the erasure (privacy_erase_core, below)
GRANT SELECT, INSERT, UPDATE ON lms.member_profile_details TO lms_app;

-- ------------------------------------------------------------------ the person's export and the erasure (step 16 of privacy_erase_core)
CREATE TEMP TABLE _erase_before ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS sig,
       (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
       coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'lms' AND p.proname = 'privacy_erase_core';

CREATE FUNCTION lms.privacy_export_collect_profile_details(p_tenant uuid, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  v_user uuid;
BEGIN
  SELECT e.user_id INTO v_user FROM lms.data_exports e WHERE e.tenant_id = p_tenant AND e.id = p_id AND e.status = 'building';
  IF v_user IS NULL THEN RAISE EXCEPTION 'export is not being built' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object(
    'profileDetails', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'currentYear', d.current_year, 'personalEmail', d.personal_email, 'linkedin', d.linkedin_url, 'github', d.github_url,
        'portfolio', d.portfolio_url, 'resume', d.resume_url, 'skills', array_to_string(d.skills, '; '), 'careerGoal', d.career_goal,
        'qualification', d.qualification, 'specialisation', d.specialisation, 'yearsOfExperience', d.years_experience,
        'officeLocation', d.office_location, 'officeHours', d.office_hours, 'researchInterests', d.research_interests,
        'orcid', d.orcid, 'scholar', d.scholar_url, 'about', d.about, 'visibleToStaff', d.visible_to_staff,
        'updatedAt', d.updated_at)), '[]'::jsonb)
      FROM lms.member_profile_details d JOIN lms.tenant_memberships m ON m.tenant_id = d.tenant_id AND m.id = d.membership_id
     WHERE d.tenant_id = p_tenant AND m.user_id = v_user));
END
$$;
REVOKE ALL ON FUNCTION lms.privacy_export_collect_profile_details(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.privacy_export_collect_profile_details(uuid, uuid) TO lms_app;

DO $mig$
DECLARE
  src text;
  mark text := '  RETURN v_out;';
  step text := $step$  -- 16 (step 18) the optional professional details of the profile: gone with the person.
  DELETE FROM lms.member_profile_details WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('profileDetailsErased', n);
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
    RAISE EXCEPTION 'a replaced function lost a setting or a grant: %', coalesce(bad, 'a function was not found');
  END IF;
END
$$;
