-- Step 20, package C: ONE streak. The Home tile counted days with ANY activity (member_activity_days: a sign-in counted),
-- Achievements counts days with XP (learner_rewards, lms.streak_current). The dashboard now reads the rewards definition,
-- so both screens, the boards and the program numbers agree (docs/metrics.md). Same signature, grants kept; SET clauses kept
-- (search_path, jit = off, as 0049 set them). It also adds dueTotal / releasedTotal: the Home tiles counted the length of lists
-- capped at 30 and 5.
CREATE OR REPLACE FUNCTION lms.learner_dashboard(p_tenant uuid, p_user uuid, p_now timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = lms, pg_temp SET jit = off
AS $$
DECLARE
  tz text := lms.tenant_tz(p_tenant);
  today date := lms.local_day(p_now, tz);
  horizon timestamptz := p_now + interval '14 days';
  result jsonb;
BEGIN
  WITH mine AS MATERIALIZED (
    SELECT p.id AS pid, p.offering_id AS oid, coalesce(o.title_override, c.title) AS title
      FROM lms.course_participants p
      JOIN lms.tenant_memberships tm ON tm.tenant_id = p.tenant_id AND tm.id = p.membership_id
      JOIN lms.course_offerings o ON o.tenant_id = p.tenant_id AND o.id = p.offering_id
      JOIN lms.courses c ON c.tenant_id = o.tenant_id AND c.id = o.course_id
     WHERE p.tenant_id = p_tenant AND tm.user_id = p_user AND tm.status = 'active'
       AND p.participation = 'learner' AND p.status = 'active' AND o.status = 'published'),
  vis AS MATERIALIZED (
    SELECT i.id, i.offering_id AS oid, i.title, i.kind, i.available_from, m.available_from AS m_from, i.created_at
      FROM lms.content_items i
      JOIN lms.content_modules m ON m.tenant_id = i.tenant_id AND m.id = i.module_id
     WHERE i.tenant_id = p_tenant AND i.offering_id IN (SELECT oid FROM mine)
       AND i.deleted_at IS NULL AND m.deleted_at IS NULL AND i.published AND m.published),
  up AS (
    SELECT 'assignment_due' AS kind, mine.oid, mine.title AS offering_title, a.item_id, v.title,
           coalesce(e.extended_due_at, a.due_at) AS at
      FROM mine
      JOIN lms.assignments a ON a.tenant_id = p_tenant AND a.offering_id = mine.oid
      JOIN vis v ON v.id = a.item_id
      LEFT JOIN lms.assignment_extensions e ON e.tenant_id = p_tenant AND e.assignment_item_id = a.item_id
                                           AND e.participant_id = mine.pid
     WHERE coalesce(e.extended_due_at, a.due_at) > p_now AND coalesce(e.extended_due_at, a.due_at) <= horizon
       AND NOT EXISTS (SELECT 1 FROM lms.submissions s
                        WHERE s.tenant_id = p_tenant AND s.assignment_item_id = a.item_id AND s.participant_id = mine.pid)
    UNION ALL
    SELECT 'assessment_closes', mine.oid, mine.title, s.item_id, v.title,
           greatest(s.closes_at, coalesce(ac.extended_close_at, s.closes_at))
      FROM mine
      JOIN lms.assessments s ON s.tenant_id = p_tenant AND s.offering_id = mine.oid
      JOIN vis v ON v.id = s.item_id
      LEFT JOIN lms.assessment_accommodations ac ON ac.tenant_id = p_tenant AND ac.assessment_item_id = s.item_id
                                                AND ac.participant_id = mine.pid
     WHERE greatest(s.closes_at, coalesce(ac.extended_close_at, s.closes_at)) > p_now
       AND greatest(s.closes_at, coalesce(ac.extended_close_at, s.closes_at)) <= horizon
       AND NOT EXISTS (SELECT 1 FROM lms.attempts t
                        WHERE t.tenant_id = p_tenant AND t.assessment_item_id = s.item_id AND t.participant_id = mine.pid
                          AND t.status <> 'in_progress')
    UNION ALL
    SELECT 'assessment_opens', mine.oid, mine.title, s.item_id, v.title, s.opens_at
      FROM mine
      JOIN lms.assessments s ON s.tenant_id = p_tenant AND s.offering_id = mine.oid
      JOIN vis v ON v.id = s.item_id
     WHERE s.opens_at > p_now AND s.opens_at <= horizon
    UNION ALL
    SELECT 'item_available', mine.oid, mine.title, v.id, v.title,
           greatest(coalesce(greatest(v.available_from, v.m_from), '-infinity'::timestamptz), v.created_at)
      FROM mine JOIN vis v ON v.oid = mine.oid
     WHERE v.kind NOT IN ('assessment', 'assignment')
       AND greatest(coalesce(greatest(v.available_from, v.m_from), '-infinity'::timestamptz), v.created_at) > p_now
       AND greatest(coalesce(greatest(v.available_from, v.m_from), '-infinity'::timestamptz), v.created_at) <= horizon),
  up_page AS (SELECT * FROM up ORDER BY at, item_id LIMIT 30),
  rel AS (
    SELECT 'assignment' AS kind, mine.oid, mine.title AS offering_title, gr.assignment_item_id AS item_id, v.title,
           gr.released_at AS at
      FROM mine
      JOIN lms.assignment_grades gr ON gr.tenant_id = p_tenant AND gr.participant_id = mine.pid
      JOIN vis v ON v.id = gr.assignment_item_id
     WHERE gr.released_at IS NOT NULL
    UNION ALL
    SELECT 'assessment', mine.oid, mine.title, t.assessment_item_id, v.title, t.released_at
      FROM mine
      JOIN lms.attempts t ON t.tenant_id = p_tenant AND t.participant_id = mine.pid
      JOIN vis v ON v.id = t.assessment_item_id
     WHERE t.released_at IS NOT NULL),
  rel_page AS (SELECT * FROM rel ORDER BY at DESC LIMIT 5),
  resume AS (
    SELECT ip.offering_id AS oid, mine.title AS offering_title, ip.item_id, v.title, ip.last_activity_at
      FROM mine
      JOIN lms.item_progress ip ON ip.tenant_id = p_tenant AND ip.participant_id = mine.pid
      JOIN vis v ON v.id = ip.item_id
     WHERE ip.status = 'in_progress'
     ORDER BY ip.last_activity_at DESC LIMIT 1),
  act AS (
    SELECT d.day FROM lms.member_activity_days d
     WHERE d.tenant_id = p_tenant AND d.user_id = p_user AND d.day > today - 400 AND d.day <= today),
  streak AS (
    SELECT coalesce((SELECT lms.streak_current(r.streak_run, r.last_active_day, r.last_bridge_day, today)
                       FROM lms.tenant_memberships tm
                       JOIN lms.learner_rewards r ON r.tenant_id = tm.tenant_id AND r.membership_id = tm.id
                      WHERE tm.tenant_id = p_tenant AND tm.user_id = p_user), 0)::int AS n),
  wk AS (
    SELECT g::date AS day, EXISTS (SELECT 1 FROM act WHERE act.day = g::date) AS active
      FROM generate_series((today - (extract(isodow FROM today)::int - 1))::timestamp,
                           (today - (extract(isodow FROM today)::int - 1) + 6)::timestamp, interval '1 day') g)
  SELECT jsonb_build_object(
    'timeZone', tz, 'today', today,
    'upcoming', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'offeringId', oid, 'offeringTitle', offering_title,
                     'itemId', item_id, 'title', title, 'at', at) ORDER BY at, item_id) FROM up_page), '[]'::jsonb),
    'released', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'offeringId', oid, 'offeringTitle', offering_title,
                     'itemId', item_id, 'title', title, 'at', at) ORDER BY at DESC) FROM rel_page), '[]'::jsonb),
    'resume', (SELECT jsonb_build_object('offeringId', oid, 'offeringTitle', offering_title, 'itemId', item_id, 'title', title)
                 FROM resume),
    'week', coalesce((SELECT jsonb_agg(jsonb_build_object('date', day, 'active', active) ORDER BY day) FROM wk), '[]'::jsonb),
    -- the lists above are capped (30 / 5); the tiles show these true totals (never a capped list's length)
    'dueTotal', (SELECT count(*) FROM up WHERE kind IN ('assignment_due', 'assessment_closes')),
    'releasedTotal', (SELECT count(*) FROM rel),
    'streak', (SELECT n FROM streak))
  INTO result;
  RETURN result;
END
$$;
