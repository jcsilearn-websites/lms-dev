-- Step 15 C: XP, streaks, badges, leaderboard rows and preference, and the placement profile are PERSONAL DATA: they are in the person's
-- export and they go with the erasure. Both erasure levels and the re-apply from the ledger after a restore come through privacy_erase_core.

CREATE FUNCTION lms.privacy_export_collect_rewards(p_tenant uuid, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  v_user uuid;
  v_member uuid;
BEGIN
  SELECT e.user_id INTO v_user FROM lms.data_exports e WHERE e.tenant_id = p_tenant AND e.id = p_id AND e.status = 'building';
  IF v_user IS NULL THEN RAISE EXCEPTION 'export is not being built' USING ERRCODE = '22023'; END IF;
  SELECT m.id INTO v_member FROM lms.tenant_memberships m WHERE m.tenant_id = p_tenant AND m.user_id = v_user;
  RETURN jsonb_build_object(
    'xp', (SELECT coalesce(jsonb_agg(jsonb_build_object('for', l.source_type, 'points', l.points, 'day', l.local_day,
                                                        'at', l.occurred_at) ORDER BY l.occurred_at, l.id), '[]'::jsonb)
             FROM (SELECT * FROM lms.xp_ledger l0 WHERE l0.tenant_id = p_tenant AND l0.membership_id = v_member
                    ORDER BY l0.occurred_at, l0.id LIMIT 20000) l),
    'streaksAndTotals', (SELECT coalesce(jsonb_agg(jsonb_build_object('totalXp', r.total_xp, 'longestStreakDays', r.longest_streak,
                                                        'lastActiveDay', r.last_active_day)), '[]'::jsonb)
             FROM lms.learner_rewards r WHERE r.tenant_id = p_tenant AND r.membership_id = v_member),
    'badges', (SELECT coalesce(jsonb_agg(jsonb_build_object('badge', b.name, 'awardedAt', lb.awarded_at) ORDER BY lb.awarded_at), '[]'::jsonb)
             FROM lms.learner_badges lb JOIN lms.badges b ON b.tenant_id = lb.tenant_id AND b.id = lb.badge_id
            WHERE lb.tenant_id = p_tenant AND lb.membership_id = v_member),
    'leaderboards', (SELECT coalesce(jsonb_agg(jsonb_build_object('board', r.board_kind, 'period', r.period, 'rank', r.rank, 'xp', r.xp)
                                               ORDER BY r.board_kind, r.board_id, r.period), '[]'::jsonb)
             FROM lms.leaderboard_rows r WHERE r.tenant_id = p_tenant AND r.membership_id = v_member),
    'leaderboardNameShown', coalesce((SELECT p.show_name FROM lms.leaderboard_prefs p
             WHERE p.tenant_id = p_tenant AND p.membership_id = v_member), false),
    'placementProfile', (SELECT coalesce(jsonb_agg(jsonb_build_object('program', tp.title, 'skill', s.name, 'earned', d.num, 'of', d.den,
                                                        'computedAt', d.computed_at) ORDER BY tp.title, s.name), '[]'::jsonb)
             FROM lms.diagnostic_scores d
             JOIN lms.training_programs tp ON tp.tenant_id = d.tenant_id AND tp.id = d.program_id
             JOIN lms.skills s ON s.tenant_id = d.tenant_id AND s.id = d.skill_id
            WHERE d.tenant_id = p_tenant AND d.membership_id = v_member));
END
$$;
REVOKE ALL ON FUNCTION lms.privacy_export_collect_rewards(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.privacy_export_collect_rewards(uuid, uuid) TO lms_app;

CREATE TEMP TABLE _erase_before ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS sig,
       (SELECT coalesce(array_agg(c ORDER BY c), ARRAY[]::text[]) FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c) AS cfg,
       coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, p.proowner::regrole::text AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'lms' AND p.proname = 'privacy_erase_core';

DO $mig$
DECLARE
  src text;
  mark text := '  RETURN v_out;';
  step text := $step$  -- 11 (step 15 C) XP, streaks, badges, leaderboard rows and the placement profile. The award run's lock first: nothing is written back.
  PERFORM pg_advisory_xact_lock(hashtextextended('rewards:' || p_tenant::text || r.membership_id::text, 0));
  DELETE FROM lms.xp_events WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  DELETE FROM lms.xp_ledger WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  v_out := v_out || jsonb_build_object('xpRowsErased', n);
  DELETE FROM lms.learner_badges WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  DELETE FROM lms.learner_rewards WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  -- the boards they were on lose the row now (new version: no cached page survives) and are ranked again by the next run
  INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id)
  SELECT DISTINCT x.tenant_id, x.board_kind, x.board_id FROM lms.leaderboard_rows x
   WHERE x.tenant_id = p_tenant AND x.membership_id = r.membership_id;
  UPDATE lms.leaderboard_state s SET version = s.version + 1
   WHERE s.tenant_id = p_tenant AND (s.board_kind, s.board_id) IN
         (SELECT x.board_kind, x.board_id FROM lms.leaderboard_rows x WHERE x.tenant_id = p_tenant AND x.membership_id = r.membership_id);
  DELETE FROM lms.leaderboard_rows WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  DELETE FROM lms.leaderboard_prefs WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
  DELETE FROM lms.diagnostic_scores WHERE tenant_id = p_tenant AND membership_id = r.membership_id;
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
    RAISE EXCEPTION 'a replaced function lost a setting or a grant: %', coalesce(bad, 'privacy_erase_core not found');
  END IF;
END
$$;
