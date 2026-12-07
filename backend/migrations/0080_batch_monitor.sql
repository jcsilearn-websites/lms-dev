-- Step 15, part A.5 (ADR 0028): the administrator's view of a batch, and intervention notes.
--  1. lms.learner_interventions: what staff did about a learner who is behind (a call, a meeting). The app can only INSERT and SELECT: a note is
--     never edited or deleted by the app (the erasure of the person scrubs it, part A.6).
--  2. lms.batch_monitor(tenant, batch, now): ONE row per active learner of a batch with the latest evaluation, the certificate state, the
--     learning completion over the program's offerings, the "behind" flag and the number of notes. A plain inlinable SQL function (no SET
--     clause, no CTE) so the caller's keyset and filters reach the base scan. SECURITY INVOKER: row-level security applies as for any read.
--     "Behind" is the SAME rule as lms.atrisk_flags (the college's own setting, a required item open longer than the offering's limit and not
--     done); the settings are read once (OFFSET 0). test/training.admin.test.ts compares the two for every learner.

CREATE TABLE lms.learner_interventions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES lms.tenants (id),
  program_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  author_user_id uuid NOT NULL REFERENCES lms.users (id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('call', 'meeting', 'message', 'other')),
  note text NOT NULL CHECK (note = btrim(note) AND length(note) BETWEEN 1 AND 2000),
  follow_up_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT learner_interventions_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT learner_interventions_program_fk FOREIGN KEY (tenant_id, program_id)
    REFERENCES lms.training_programs (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT learner_interventions_membership_fk FOREIGN KEY (tenant_id, membership_id)
    REFERENCES lms.tenant_memberships (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX learner_interventions_learner_idx ON lms.learner_interventions (tenant_id, program_id, membership_id, id DESC);

ALTER TABLE lms.learner_interventions ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.learner_interventions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_interventions_all ON lms.learner_interventions FOR ALL TO lms_app
  USING (tenant_id = (SELECT lms.current_tenant_id())) WITH CHECK (tenant_id = (SELECT lms.current_tenant_id()));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    EXECUTE format('CREATE POLICY owner_all ON lms.learner_interventions FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
  END IF;
END
$$;
GRANT SELECT, INSERT ON lms.learner_interventions TO lms_app;

CREATE FUNCTION lms.batch_monitor(p_tenant uuid, p_batch uuid, p_now timestamptz)
RETURNS TABLE (membership_id uuid, user_id uuid, display_name text, email text, evaluation_id uuid, evaluated_at timestamptz,
               eligible boolean, level text, overall_num numeric, overall_den numeric, certificate_id uuid, certificate_status text,
               completed_required bigint, total_required bigint, behind boolean, notes bigint)
LANGUAGE sql STABLE
AS $$
  SELECT bl.membership_id, mi.user_id, mi.display_name, mi.email, ev.id, ev.evaluated_at, ev.eligible, ev.level, ev.overall_num, ev.overall_den,
         ce.id, ce.status, coalesce(lp.completed, 0), coalesce(lp.total, 0),
         coalesce((st.v ->> 'behindEnabled')::boolean AND coalesce(lp.behind_items, 0) > 0, false),
         (SELECT count(*) FROM lms.learner_interventions i
           WHERE i.tenant_id = bl.tenant_id AND i.program_id = bl.program_id AND i.membership_id = bl.membership_id)
    FROM lms.batch_learners bl
    JOIN lms.member_identity mi ON mi.tenant_id = bl.tenant_id AND mi.membership_id = bl.membership_id
    -- the settings are read ONCE, not per learner
    CROSS JOIN (SELECT lms.atrisk_settings(p_tenant) AS v OFFSET 0) st
    LEFT JOIN LATERAL (
      SELECT e.id, e.evaluated_at, e.eligible, e.level, e.overall_num, e.overall_den
        FROM lms.program_evaluations e
       WHERE e.tenant_id = bl.tenant_id AND e.program_id = bl.program_id AND e.membership_id = bl.membership_id
       ORDER BY e.evaluated_at DESC, e.id DESC LIMIT 1 OFFSET 0) ev ON true
    LEFT JOIN LATERAL (
      -- the live certificate, else the latest revoked one
      SELECT c.id, c.status
        FROM lms.certificates c
       WHERE c.tenant_id = bl.tenant_id AND c.program_id = bl.program_id AND c.membership_id = bl.membership_id
       ORDER BY (c.status = 'revoked'), c.id DESC LIMIT 1 OFFSET 0) ce ON true
    LEFT JOIN LATERAL (
      SELECT sum(r.completed_required) AS completed, sum(r.total_required) AS total, sum(r.behind_items) AS behind_items
        FROM lms.stage_offerings so
        JOIN lms.rollup_learner_offering r ON r.tenant_id = so.tenant_id AND r.offering_id = so.offering_id AND r.user_id = mi.user_id
       WHERE so.tenant_id = bl.tenant_id AND so.program_id = bl.program_id
       OFFSET 0) lp ON true
   WHERE bl.tenant_id = p_tenant AND bl.batch_id = p_batch AND bl.status = 'active'
$$;
REVOKE ALL ON FUNCTION lms.batch_monitor(uuid, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.batch_monitor(uuid, uuid, timestamptz) TO lms_app;
