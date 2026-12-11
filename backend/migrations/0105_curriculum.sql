-- Step 17: the Professional Track curriculum (docs/adr/0037-curriculum-loader.md).
--
-- 1. A practice quiz may show the right answers and the explanations as soon as it is handed in ('immediate'). lms.results_visible already
--    answers true for 'immediate'; only the CHECK refused it. The default stays 'never'.
-- 2. What the curriculum loader installed: one row per program (the outline the "My career path" and staff "Curriculum" pages read) and one
--    row per stable content key, so a second run updates what the first one made instead of making it again.

ALTER TABLE lms.assessments DROP CONSTRAINT assessments_answers_visibility_check;
ALTER TABLE lms.assessments ADD CONSTRAINT assessments_answers_visibility_check
  CHECK (answers_visibility IN ('never', 'immediate', 'after_close', 'after_release'));

CREATE TABLE lms.curriculum_installs (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id) ON DELETE CASCADE,
  program_id uuid NOT NULL,
  package_code text NOT NULL CHECK (length(package_code) BETWEEN 1 AND 30),
  package_version integer NOT NULL CHECK (package_version >= 1),
  outline jsonb NOT NULL CHECK (octet_length(outline::text) <= 400000),
  installed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, program_id),
  CONSTRAINT curriculum_installs_code_key UNIQUE (tenant_id, package_code),
  CONSTRAINT curriculum_installs_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE lms.curriculum_keys (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id) ON DELETE CASCADE,
  package_code text NOT NULL CHECK (length(package_code) BETWEEN 1 AND 30),
  key text NOT NULL CHECK (length(key) BETWEEN 1 AND 100),
  kind text NOT NULL CHECK (length(kind) BETWEEN 1 AND 30),
  -- the object the key stands for (an item, a question, a rubric, ...): of several tables, so not a foreign key
  target_id uuid NOT NULL,
  content_hash text NOT NULL DEFAULT '' CHECK (length(content_hash) <= 64),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, package_code, key)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['curriculum_installs', 'curriculum_keys'] LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))', t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;

GRANT SELECT, INSERT ON lms.curriculum_installs, lms.curriculum_keys TO lms_app;
GRANT UPDATE (package_version, outline, updated_at) ON lms.curriculum_installs TO lms_app;
GRANT UPDATE (target_id, content_hash, updated_at) ON lms.curriculum_keys TO lms_app;
