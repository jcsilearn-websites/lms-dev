-- Step 15 E, stage 4: a listening prompt may be limited to a number of plays and may carry a transcript.
-- Both are settings of the question VERSION (its presentation): `maxPlays`, and `transcript` only when the learner may see it.
-- The number of plays used lives on the attempt's own question row and is increased by ONE function, with the limit inside the write.

ALTER TABLE lms.attempt_questions ADD COLUMN audio_plays integer NOT NULL DEFAULT 0 CHECK (audio_plays >= 0);

CREATE OR REPLACE FUNCTION lms.question_public(p_presentation jsonb, p_seed uuid)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = lms, pg_temp
AS $$
  SELECT coalesce(jsonb_object_agg(x.k, x.v) FILTER (WHERE x.v IS NOT NULL AND x.v <> 'null'::jsonb), '{}'::jsonb) FROM jsonb_each(jsonb_build_object(
    'targets', (SELECT jsonb_agg(e ORDER BY md5(p_seed::text || (e ->> 'id'))) FROM jsonb_array_elements(p_presentation -> 'targets') e),
    'blanks', p_presentation -> 'blanks',
    'items', p_presentation -> 'items',
    'audio', p_presentation -> 'audio',
    'maxPlays', p_presentation -> 'maxPlays',
    'transcript', p_presentation -> 'transcript',
    'criteria', p_presentation -> 'criteria',
    'maxSeconds', p_presentation -> 'maxSeconds')) x(k, v)
$$;

-- attempt_read as in 0085, plus `playsUsed` on a question whose prompt is limited
CREATE OR REPLACE FUNCTION lms.attempt_read(p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid, p_grace integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  att lms.attempts;
  s lms.assessments;
  title text;
BEGIN
  SELECT a.* INTO att FROM lms.attempts a
   WHERE a.tenant_id = p_tenant AND a.id = p_attempt AND a.offering_id = p_offering
     AND EXISTS (SELECT 1 FROM lms.course_participants cp
                   JOIN lms.tenant_memberships tm ON tm.tenant_id = cp.tenant_id AND tm.id = cp.membership_id
                  WHERE cp.tenant_id = a.tenant_id AND cp.id = a.participant_id AND cp.status = 'active'
                    AND tm.user_id = p_user AND tm.status = 'active');
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF att.status = 'in_progress' AND now() > att.deadline_at + make_interval(secs => p_grace) THEN
    PERFORM lms.attempts_finalize(ARRAY[p_tenant], ARRAY[att.id], 'deadline');
    SELECT * INTO att FROM lms.attempts WHERE tenant_id = p_tenant AND id = p_attempt;
  END IF;
  SELECT * INTO s FROM lms.assessments WHERE tenant_id = p_tenant AND item_id = att.assessment_item_id;
  SELECT i.title INTO title FROM lms.content_items i WHERE i.tenant_id = p_tenant AND i.id = att.assessment_item_id;
  RETURN jsonb_build_object(
    'result', 'ok',
    'attempt', jsonb_build_object(
      'id', att.id, 'itemId', att.assessment_item_id, 'title', title, 'kind', s.kind, 'attemptNo', att.attempt_no,
      'status', att.status, 'startedAt', att.started_at, 'deadlineAt', att.deadline_at, 'serverNow', now(),
      'submittedAt', att.submitted_at),
    'questions', CASE WHEN att.status <> 'in_progress' THEN '[]'::jsonb ELSE coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'position', aq.position, 'type', v.type, 'points', aq.points,
               'stem', v.presentation -> 'stem',
               'images', coalesce(v.presentation -> 'images', '[]'::jsonb),
               'maxWords', v.presentation -> 'maxWords',
               'options', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o ->> 'id', 'text', o -> 'text')
                                                     ORDER BY array_position(aq.option_order, o ->> 'id'))
                                      FROM jsonb_array_elements(coalesce(v.presentation -> 'options', '[]'::jsonb)) o), '[]'::jsonb),
               'answer', aq.answer, 'rev', aq.rev, 'flagged', aq.flagged)
             || lms.question_public(v.presentation, aq.attempt_id)
             || CASE WHEN v.presentation ->> 'maxPlays' IS NULL THEN '{}'::jsonb
                     ELSE jsonb_build_object('playsUsed', aq.audio_plays) END
             ORDER BY aq.position)
        FROM lms.attempt_questions aq
        JOIN LATERAL (SELECT vv.type, vv.presentation FROM lms.question_versions vv
                       WHERE vv.tenant_id = aq.tenant_id AND vv.id = aq.question_version_id OFFSET 0) v ON true
       WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt), '[]'::jsonb) END);
END
$$;

-- One play of a limited prompt: counted and answered with the stored object, or refused. The limit is a condition of the UPDATE,
-- so two requests at once can never both take the last play (the second one re-reads the row after the first commits).
CREATE FUNCTION lms.attempt_audio_play(
  p_tenant uuid, p_user uuid, p_offering uuid, p_attempt uuid, p_position integer, p_grace integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = lms, pg_temp
AS $$
DECLARE
  att lms.attempts;
  max_plays integer;
  prompt_file uuid;
  version_id uuid;
  used integer;
  f record;
BEGIN
  SELECT a.* INTO att FROM lms.attempts a
   WHERE a.tenant_id = p_tenant AND a.id = p_attempt AND a.offering_id = p_offering
     AND EXISTS (SELECT 1 FROM lms.course_participants cp
                   JOIN lms.tenant_memberships tm ON tm.tenant_id = cp.tenant_id AND tm.id = cp.membership_id
                  WHERE cp.tenant_id = a.tenant_id AND cp.id = a.participant_id AND cp.status = 'active'
                    AND tm.user_id = p_user AND tm.status = 'active');
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF att.status <> 'in_progress' OR now() > att.deadline_at + make_interval(secs => p_grace) THEN
    RETURN jsonb_build_object('result', 'closed');
  END IF;

  SELECT (v.presentation ->> 'maxPlays')::integer, (v.presentation -> 'audio' ->> 'fileId')::uuid, aq.question_version_id
    INTO max_plays, prompt_file, version_id
    FROM lms.attempt_questions aq
    JOIN LATERAL (SELECT vv.presentation FROM lms.question_versions vv
                   WHERE vv.tenant_id = aq.tenant_id AND vv.id = aq.question_version_id OFFSET 0) v ON true
   WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt AND aq.position = p_position;
  IF NOT FOUND OR max_plays IS NULL OR prompt_file IS NULL THEN RETURN jsonb_build_object('result', 'no_prompt'); END IF;

  SELECT x.storage_key, x.original_name, x.content_type INTO f
    FROM lms.question_files qf
    JOIN lms.files x ON x.tenant_id = qf.tenant_id AND x.id = qf.file_id AND x.status = 'ready'
   WHERE qf.tenant_id = p_tenant AND qf.question_version_id = version_id AND qf.file_id = prompt_file;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'no_prompt'); END IF;

  UPDATE lms.attempt_questions aq SET audio_plays = aq.audio_plays + 1
   WHERE aq.tenant_id = p_tenant AND aq.attempt_id = p_attempt AND aq.position = p_position AND aq.audio_plays < max_plays
  RETURNING aq.audio_plays INTO used;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'limit', 'playsUsed', max_plays, 'maxPlays', max_plays); END IF;

  RETURN jsonb_build_object('result', 'ok', 'playsUsed', used, 'maxPlays', max_plays,
    'storage_key', f.storage_key, 'original_name', f.original_name, 'content_type', f.content_type);
END
$$;
REVOKE ALL ON FUNCTION lms.attempt_audio_play(uuid, uuid, uuid, uuid, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lms.attempt_audio_play(uuid, uuid, uuid, uuid, integer, integer) TO lms_app;
