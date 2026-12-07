-- Step 15 B: bulk question import (CSV / XLSX). Two phases: the worker validates into a staging table (nothing in the bank changes),
-- then, after the person confirms, the worker creates every question in ONE statement (all or none).
--
-- Idempotent twice over: (tenant, request_key) = one upload per intention; one APPLIED import per course and content (a hash of the
-- parsed cells, so the same rows as CSV or XLSX count as the same file).

CREATE TABLE lms.question_bulk_imports (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  course_id uuid NOT NULL,
  created_by uuid NOT NULL,
  request_key uuid NOT NULL,
  file_name text NOT NULL CHECK (length(file_name) <= 255),
  format text NOT NULL CHECK (format IN ('csv', 'xlsx')),
  file_sha256 text NOT NULL CHECK (length(file_sha256) = 64),
  -- the uploaded bytes, until validation has read them
  storage_key text,
  -- whether the uploader may tag skills (decided when they uploaded)
  may_tag_skills boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'validating'
    CHECK (status IN ('validating', 'validated', 'committing', 'applied', 'cancelled', 'failed')),
  total_rows integer CHECK (total_rows BETWEEN 0 AND 5000),
  processed_rows integer NOT NULL DEFAULT 0,
  invalid_rows integer NOT NULL DEFAULT 0,
  created_count integer NOT NULL DEFAULT 0,
  content_hash text CHECK (length(content_hash) = 64),
  failure text CHECK (length(failure) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT question_bulk_imports_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT question_bulk_imports_request_key UNIQUE (tenant_id, request_key),
  CONSTRAINT question_bulk_imports_course_fk FOREIGN KEY (tenant_id, course_id)
    REFERENCES lms.courses (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX question_bulk_imports_course_idx ON lms.question_bulk_imports (tenant_id, course_id, created_at DESC);
-- one import of a course is worked on at a time
CREATE UNIQUE INDEX question_bulk_imports_running ON lms.question_bulk_imports (tenant_id, course_id)
  WHERE status IN ('validating', 'committing');
-- the same content is never created twice in a course
CREATE UNIQUE INDEX question_bulk_imports_applied_content ON lms.question_bulk_imports (tenant_id, course_id, content_hash)
  WHERE status = 'applied';

CREATE TABLE lms.question_bulk_rows (
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  import_id uuid NOT NULL,
  row_no integer NOT NULL CHECK (row_no >= 1),
  -- the ids the question will get, chosen at validation so the commit is one set-based statement
  question_id uuid NOT NULL,
  version_id uuid NOT NULL,
  parsed jsonb,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  PRIMARY KEY (tenant_id, import_id, row_no),
  CONSTRAINT question_bulk_rows_import_fk FOREIGN KEY (tenant_id, import_id)
    REFERENCES lms.question_bulk_imports (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX question_bulk_rows_invalid_idx ON lms.question_bulk_rows (tenant_id, import_id, row_no) WHERE parsed IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['question_bulk_imports', 'question_bulk_rows']
  LOOP
    EXECUTE format('ALTER TABLE lms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE lms.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON lms.%I FOR ALL TO lms_app USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()))',
      t || '_all', t);
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
      EXECUTE format('CREATE POLICY owner_all ON lms.%I FOR ALL TO %I USING (true) WITH CHECK (true)', t, current_user);
    END IF;
  END LOOP;
END
$$;
GRANT SELECT, INSERT ON lms.question_bulk_imports TO lms_app;
GRANT UPDATE (status, storage_key, total_rows, processed_rows, invalid_rows, created_count, content_hash, failure, finished_at)
  ON lms.question_bulk_imports TO lms_app;
GRANT SELECT, INSERT, DELETE ON lms.question_bulk_rows TO lms_app;

-- The worker's housekeeping, all colleges: an import nobody confirmed within 7 days is cancelled; the staged rows of everything that
-- ended 7 days ago go (the import row stays as the record). Returns the uploaded files that are no longer needed.
CREATE FUNCTION lms.question_bulk_purge(p_now timestamptz)
RETURNS TABLE (r_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
BEGIN
  UPDATE lms.question_bulk_imports SET status = 'cancelled', finished_at = p_now
   WHERE status = 'validated' AND created_at <= p_now - interval '7 days';
  DELETE FROM lms.question_bulk_rows r USING lms.question_bulk_imports i
   WHERE r.tenant_id = i.tenant_id AND r.import_id = i.id
     AND i.status IN ('applied', 'cancelled', 'failed') AND i.finished_at <= p_now - interval '7 days';
  RETURN QUERY
  WITH due AS (
    SELECT i.id, i.storage_key FROM lms.question_bulk_imports i
     WHERE i.storage_key IS NOT NULL AND i.status IN ('validated', 'applied', 'cancelled', 'failed')
     LIMIT 500),
  cleared AS (
    UPDATE lms.question_bulk_imports i SET storage_key = NULL FROM due WHERE i.id = due.id RETURNING 1)
  SELECT due.storage_key FROM due;
END
$$;
REVOKE ALL ON FUNCTION lms.question_bulk_purge(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.question_bulk_purge(timestamptz) TO lms_app;
