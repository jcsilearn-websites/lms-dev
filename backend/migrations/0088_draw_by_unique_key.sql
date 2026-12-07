-- The paper draw of a large question bank. Bulk import (0087) makes banks of thousands of questions ordinary, and in a college
-- without statistics the pool query of lms.assessment_draw (0029) was quadratic: 0.9 s to 2.5 s to start one attempt against a
-- 5,000-question bank. Same rules and same signature; now the candidates come from ONE index range (the tag's, or the course's)
-- and every question and version is reached by its key (the closed range + ORDER BY of 0084, so a shorter index is not preferred).

CREATE OR REPLACE FUNCTION lms.assessment_draw(p_tenant uuid, p_item uuid)
RETURNS TABLE (pos integer, question_id uuid, version_id uuid, points numeric, option_order text[])
LANGUAGE plpgsql VOLATILE SET search_path = lms, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  s lms.assessments;
  slot record;
  r record;
  qids uuid[] := '{}';
  vids uuid[] := '{}';
  pts numeric[] := '{}';
  got integer;
BEGIN
  SELECT * INTO s FROM lms.assessments WHERE tenant_id = p_tenant AND item_id = p_item;
  FOR slot IN SELECT * FROM lms.assessment_slots WHERE tenant_id = p_tenant AND assessment_item_id = p_item ORDER BY position LOOP
    IF slot.kind = 'fixed' THEN
      IF slot.question_id = ANY (qids) THEN CONTINUE; END IF;
      qids := qids || slot.question_id;
      vids := vids || (SELECT q.current_version_id FROM lms.questions q WHERE q.tenant_id = p_tenant AND q.id = slot.question_id);
      pts := pts || slot.points;
    ELSE
      got := 0;
      FOR r IN
        WITH candidates AS MATERIALIZED (
          SELECT t.question_id AS id FROM lms.question_tags t
           WHERE slot.tag IS NOT NULL AND t.tenant_id = p_tenant AND t.course_id = s.course_id AND t.tag = slot.tag
          UNION ALL
          SELECT a.id FROM lms.questions a
           WHERE slot.tag IS NULL AND a.tenant_id = p_tenant AND a.course_id = s.course_id AND a.status = 'active')
        SELECT q.id, q.current_version_id
          FROM candidates c
         CROSS JOIN LATERAL (
           SELECT x.id, x.course_id, x.status, x.current_version_id FROM lms.questions x
            WHERE x.tenant_id = p_tenant AND x.id >= c.id AND x.id <= c.id
            ORDER BY x.id LIMIT 1) q
         CROSS JOIN LATERAL (
           SELECT y.difficulty FROM lms.question_versions y
            WHERE y.tenant_id = p_tenant AND y.id >= q.current_version_id AND y.id <= q.current_version_id
            ORDER BY y.id LIMIT 1) v
         WHERE q.course_id = s.course_id AND q.status = 'active'
           AND (slot.difficulty IS NULL OR v.difficulty = slot.difficulty)
           AND NOT (q.id = ANY (qids))
         ORDER BY random() LIMIT slot.count
      LOOP
        qids := qids || r.id; vids := vids || r.current_version_id; pts := pts || slot.points; got := got + 1;
      END LOOP;
      IF got < slot.count THEN
        RAISE EXCEPTION 'pool of slot % has too few questions', slot.position USING ERRCODE = 'LMS01';
      END IF;
    END IF;
  END LOOP;
  RETURN QUERY
    SELECT (row_number() OVER (ORDER BY CASE WHEN s.shuffle_questions THEN random() END, d.ord))::integer,
           d.qid, d.vid, d.pt,
           coalesce((SELECT array_agg(o.o ->> 'id' ORDER BY CASE WHEN s.shuffle_options THEN random() END, o.ord)
                       FROM (SELECT y.presentation FROM lms.question_versions y
                              WHERE y.tenant_id = p_tenant AND y.id >= d.vid AND y.id <= d.vid
                              ORDER BY y.id LIMIT 1) v,
                            LATERAL jsonb_array_elements(coalesce(v.presentation -> 'options', '[]'::jsonb)) WITH ORDINALITY o(o, ord)),
                    '{}'::text[])
      FROM unnest(qids, vids, pts) WITH ORDINALITY d(qid, vid, pt, ord);
END
$$;
