-- Step 15 fix: removing someone from a batch closed EVERY manual participation they had in the program's offerings, including ones an
-- administrator had given them before (or after) the batch. `by_program` records what the program itself created or brought back; only
-- those are closed. An administrator adding, changing or removing the participant takes it over (courses.repository sets false).
-- A membership removal and restore (the sync) keeps the mark. Rows written before this migration are false: they are left alone.
ALTER TABLE lms.course_participants ADD COLUMN by_program boolean NOT NULL DEFAULT false;
GRANT UPDATE (by_program) ON lms.course_participants TO lms_app;

CREATE OR REPLACE FUNCTION lms.program_apply(p_tenant uuid, p_program uuid, p_memberships uuid[])
RETURNS integer
LANGUAGE plpgsql SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE n integer;
BEGIN
  WITH who AS (
    SELECT bl.membership_id, 'learner'::lms.participation_type AS participation
      FROM lms.batch_learners bl
     WHERE bl.tenant_id = p_tenant AND bl.program_id = p_program AND bl.status = 'active'
       AND (p_memberships IS NULL OR bl.membership_id = ANY (p_memberships))
    UNION
    SELECT bt.membership_id, bt.participation
      FROM lms.batch_trainers bt
     WHERE bt.tenant_id = p_tenant AND bt.program_id = p_program AND bt.status = 'active'
       AND (p_memberships IS NULL OR bt.membership_id = ANY (p_memberships))
  ), eligible AS (
    SELECT w.* FROM who w
     WHERE EXISTS (SELECT 1 FROM lms.tenant_memberships tm
                    WHERE tm.tenant_id = p_tenant AND tm.id = w.membership_id AND tm.status IN ('active', 'pending'))
  ), offs AS (
    SELECT so.offering_id FROM lms.stage_offerings so WHERE so.tenant_id = p_tenant AND so.program_id = p_program
  ), ins AS (
    INSERT INTO lms.course_participants (id, tenant_id, offering_id, membership_id, participation, source, by_program)
    SELECT lms.uuid_v7(), p_tenant, o.offering_id, e.membership_id, e.participation, 'manual', true
      FROM eligible e CROSS JOIN offs o
    ON CONFLICT (tenant_id, offering_id, membership_id) DO UPDATE
       SET status = 'active', removed_reason = NULL, source = 'manual', source_section_id = NULL, by_program = true,
           updated_at = now()
     WHERE lms.course_participants.status = 'removed'
       AND lms.course_participants.participation = EXCLUDED.participation
    RETURNING 1)
  SELECT count(*) INTO n FROM ins;
  RETURN n;
END
$$;

CREATE OR REPLACE FUNCTION lms.batch_learner_remove(p_tenant uuid, p_batch uuid, p_membership uuid)
RETURNS jsonb
LANGUAGE plpgsql SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE prog uuid; closed integer;
BEGIN
  UPDATE lms.batch_learners SET status = 'removed', removed_at = now()
   WHERE tenant_id = p_tenant AND batch_id = p_batch AND membership_id = p_membership AND status = 'active'
  RETURNING program_id INTO prog;
  IF prog IS NULL THEN RETURN NULL; END IF;
  WITH closing AS (
    UPDATE lms.course_participants cp SET status = 'removed', removed_reason = 'manual', updated_at = now()
     WHERE cp.tenant_id = p_tenant AND cp.membership_id = p_membership AND cp.participation = 'learner' AND cp.status = 'active'
       AND cp.source = 'manual' AND cp.by_program
       AND EXISTS (SELECT 1 FROM lms.stage_offerings so WHERE so.tenant_id = p_tenant AND so.program_id = prog AND so.offering_id = cp.offering_id)
       AND NOT EXISTS (SELECT 1 FROM lms.batch_learners bl
                         JOIN lms.stage_offerings so2 ON so2.tenant_id = bl.tenant_id AND so2.program_id = bl.program_id
                        WHERE bl.tenant_id = p_tenant AND bl.membership_id = p_membership AND bl.status = 'active'
                          AND so2.offering_id = cp.offering_id)
    RETURNING 1)
  SELECT count(*) INTO closed FROM closing;
  RETURN jsonb_build_object('programId', prog, 'participationsClosed', closed);
END
$$;
