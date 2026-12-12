-- Step 19: profile photos. One small image per ACCOUNT (a person has one photo in every college and, for a platform administrator,
-- on the admin host). The browser resizes to 256 x 256 WebP; the API validates the bytes; here they are stored (at most 200 KB).
-- Visibility = the rule of the member lists: a person's own photo, or a person with an ACTIVE membership in the college of the
-- request (RLS, not application code). No sensitive data: a photograph is stored only when the person chose to upload one.

CREATE TABLE lms.user_avatars (
  user_id uuid PRIMARY KEY REFERENCES lms.users (id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  content_type text NOT NULL DEFAULT 'image/webp' CHECK (content_type = 'image/webp'),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 100 AND 204800),
  width smallint NOT NULL CHECK (width BETWEEN 64 AND 512),
  etag text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE lms.user_avatars ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.user_avatars FORCE ROW LEVEL SECURITY;

CREATE POLICY user_avatars_read ON lms.user_avatars FOR SELECT TO lms_app
  USING (
    user_id = (SELECT lms.current_user_id())
    OR EXISTS (
      SELECT 1 FROM lms.tenant_memberships m
       WHERE m.user_id = lms.user_avatars.user_id
         AND m.tenant_id = (SELECT lms.current_tenant_id())
         AND m.status = 'active'
    )
  );
CREATE POLICY user_avatars_insert ON lms.user_avatars FOR INSERT TO lms_app
  WITH CHECK (user_id = (SELECT lms.current_user_id()));
CREATE POLICY user_avatars_update ON lms.user_avatars FOR UPDATE TO lms_app
  USING (user_id = (SELECT lms.current_user_id())) WITH CHECK (user_id = (SELECT lms.current_user_id()));
CREATE POLICY user_avatars_delete ON lms.user_avatars FOR DELETE TO lms_app
  USING (user_id = (SELECT lms.current_user_id()));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    EXECUTE format('CREATE POLICY owner_all ON lms.user_avatars FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
  END IF;
END
$$;
GRANT SELECT, INSERT, UPDATE, DELETE ON lms.user_avatars TO lms_app;

-- Erasing the ACCOUNT removes the photo with it (the college-level erasure hides it: the membership is no longer active).
CREATE FUNCTION lms.user_avatars_on_erase() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  DELETE FROM lms.user_avatars WHERE user_id = NEW.id;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION lms.user_avatars_on_erase() FROM PUBLIC;
CREATE TRIGGER users_erase_avatar AFTER UPDATE OF erased_at ON lms.users
  FOR EACH ROW WHEN (NEW.erased_at IS NOT NULL AND OLD.erased_at IS NULL)
  EXECUTE FUNCTION lms.user_avatars_on_erase();
