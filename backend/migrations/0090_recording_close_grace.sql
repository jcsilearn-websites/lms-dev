-- Part C, step 0: a recording whose upload was started before the exam closed counts when it is confirmed within 2 minutes of the close.
-- "Closed" = the attempt's deadline, or the hand-in when that came first. After the close the answer cannot be saved any more, so the
-- confirm itself names the recording in the answer and, on an attempt already handed in, puts the question back before a grader.
-- Same signature as 0086: owner and grants stay.
CREATE OR REPLACE FUNCTION lms.recording_finish(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid, p_recording uuid, p_accepted boolean,
                                     p_duration_ms integer, p_sha256 text, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  att record;
  rec lms.speaking_recordings;
  v_attempt lms.attempts;
  v_closed timestamptz;
  v_attach boolean := false;
  v_current record;
BEGIN
  SELECT * INTO att FROM lms.recording_own_attempt(p_tenant, p_user, p_offering, p_attempt);
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  -- NO KEY UPDATE, not SHARE: a late recording changes the attempt, and two confirms upgrading a shared lock would deadlock
  SELECT * INTO v_attempt FROM lms.attempts a WHERE a.tenant_id = p_tenant AND a.id = p_attempt FOR NO KEY UPDATE;
  SELECT * INTO att FROM lms.recording_own_attempt(p_tenant, p_user, p_offering, p_attempt);
  SELECT * INTO rec FROM lms.speaking_recordings r
   WHERE r.tenant_id = p_tenant AND r.id = p_recording AND r.attempt_id = p_attempt AND r.participant_id = att.participant_id
   FOR UPDATE;
  IF NOT FOUND OR rec.status = 'deleted' THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF rec.status = 'ready' THEN RETURN jsonb_build_object('result', 'ok', 'durationMs', rec.duration_ms); END IF;
  -- the exam closed at its deadline, or earlier when the learner handed in
  v_closed := least(v_attempt.deadline_at, coalesce(v_attempt.submitted_at, v_attempt.deadline_at));
  IF v_attempt.status <> 'in_progress' OR p_now > v_attempt.deadline_at THEN
    IF rec.created_at <= v_closed AND p_now <= v_closed + interval '2 minutes' THEN
      v_attach := true; -- it counts: nobody can save the answer any more, so this call does
    ELSIF v_attempt.status <> 'in_progress' OR p_now > v_attempt.deadline_at + interval '2 minutes' THEN
      RETURN jsonb_build_object('result', 'submitted');
    END IF;
  END IF;
  IF v_attach THEN
    SELECT aq.manual_state, r.created_at AS taken_at INTO v_current
      FROM lms.attempt_questions aq
      LEFT JOIN lms.speaking_recordings r ON r.tenant_id = aq.tenant_id AND r.attempt_id = aq.attempt_id AND r.position = aq.position
                                         AND r.id::text = aq.answer ->> 'r'
     WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt AND aq.position = rec.position;
    -- a person's mark stands, and a take started later than this one stays the answer
    IF v_current.manual_state = 'graded' OR v_current.taken_at > rec.created_at THEN
      RETURN jsonb_build_object('result', 'submitted');
    END IF;
  END IF;
  IF p_accepted THEN
    UPDATE lms.speaking_recordings SET status = 'ready', duration_ms = p_duration_ms, sha256 = p_sha256, confirmed_at = p_now
     WHERE tenant_id = p_tenant AND id = p_recording;
  ELSE
    UPDATE lms.speaking_recordings SET status = 'deleted', deleted_reason = 'rejected', deleted_at = p_now
     WHERE tenant_id = p_tenant AND id = p_recording;
  END IF;
  IF p_accepted AND v_attach THEN
    UPDATE lms.attempt_questions aq
       SET answer = jsonb_build_object('r', p_recording), answered_at = p_now,
           score = CASE WHEN v_attempt.status = 'in_progress' THEN aq.score ELSE 0 END,
           manual_state = CASE WHEN v_attempt.status = 'in_progress' OR aq.dropped THEN aq.manual_state ELSE 'pending' END
     WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt AND aq.position = rec.position;
    -- an attempt already handed in is waiting for a grader again (one handed in by nobody yet is scored when it is closed)
    IF v_attempt.status <> 'in_progress' THEN
      UPDATE lms.attempts a
         SET score = tot.score, pending_manual = tot.pending,
             status = CASE WHEN tot.pending = 0 THEN 'graded' ELSE 'submitted' END,
             graded_at = CASE WHEN tot.pending = 0 THEN a.graded_at END
        FROM (SELECT coalesce(sum(x.score) FILTER (WHERE NOT x.dropped), 0) AS score,
                     count(*) FILTER (WHERE x.manual_state = 'pending')::integer AS pending
                FROM lms.attempt_questions x WHERE x.tenant_id = p_tenant AND x.attempt_id = p_attempt) tot
       WHERE a.tenant_id = p_tenant AND a.id = p_attempt;
    END IF;
  END IF;
  INSERT INTO lms.audit_log (id, tenant_id, actor_user_id, action, target_type, target_id, metadata)
  VALUES (lms.uuid_v7(), p_tenant, p_user, CASE WHEN p_accepted THEN 'recording.upload' ELSE 'recording.reject' END, 'recording',
          p_recording::text, jsonb_build_object('attemptId', p_attempt, 'position', rec.position, 'afterClose', v_attach));
  RETURN jsonb_build_object('result', 'ok', 'durationMs', p_duration_ms);
END
$$;
