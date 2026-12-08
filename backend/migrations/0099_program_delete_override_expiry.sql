-- Step 15 E, stage 5: a training program can be soft deleted, and a per-learner unlock override can end by itself.

-- A deleted program keeps its row: certificates, evaluations and the audit trail point at it. Its code stays taken.
ALTER TABLE lms.training_programs ADD COLUMN deleted_at timestamptz;
GRANT UPDATE (deleted_at) ON lms.training_programs TO lms_app;

ALTER TABLE lms.unlock_overrides ADD COLUMN expires_at timestamptz;
-- granting again over an override that has EXPIRED renews that row (one live row per learner and target stays true)
GRANT UPDATE (reason, granted_by, granted_at, expires_at) ON lms.unlock_overrides TO lms_app;

-- The one unlock verdict (0075), with the end of an override added. Same signature and SET clauses; the grants stay.
CREATE OR REPLACE FUNCTION lms.unlock_blocked(p_tenant uuid, p_participant uuid, p_item uuid, p_module uuid, p_now timestamptz)
RETURNS text
LANGUAGE sql STABLE SET search_path = lms, pg_temp SET jit = off
AS $$
  SELECT r.rule_kind || ':' || r.id::text
    FROM lms.unlock_rules r
   WHERE r.tenant_id = p_tenant
     AND ((r.target_kind = 'item' AND r.target_id = p_item) OR (r.target_kind = 'module' AND r.target_id = p_module))
     AND NOT EXISTS (SELECT 1 FROM lms.unlock_overrides o
                      WHERE o.tenant_id = p_tenant AND o.participant_id = p_participant
                        AND o.target_kind = r.target_kind AND o.target_id = r.target_id AND o.revoked_at IS NULL
                        AND (o.expires_at IS NULL OR o.expires_at > p_now))
     AND NOT (CASE r.rule_kind
       WHEN 'date' THEN p_now >= r.unlock_at
       WHEN 'after_complete' THEN EXISTS (
         SELECT 1 FROM lms.item_progress ip
          WHERE ip.tenant_id = p_tenant AND ip.participant_id = p_participant AND ip.item_id = r.ref_item_id
            AND ip.status = 'completed')
       ELSE EXISTS (
         SELECT 1 FROM lms.attempts a
          WHERE a.tenant_id = p_tenant AND a.participant_id = p_participant AND a.assessment_item_id = r.ref_item_id
            AND a.status = 'graded' AND a.max_score > 0 AND a.score * 100 >= r.min_percent * a.max_score)
     END)
   ORDER BY r.id
   LIMIT 1
$$;
