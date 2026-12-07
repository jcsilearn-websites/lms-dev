import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { loadDotEnv, parseOwnerEnv } from '../src/config/env';
import { newId } from '../src/core/uuid';
import { connectionConfig } from '../src/db/connection';
import { deleteTenantCascade } from '../src/db/dev-cleanup';

// Step 15 benchmark (docs/benchmarks.md, "Step 15"): one training program, one batch of 5,000 learners, four quarters (offerings) of 15 required
// items and one graded quiz each, six skills, three levels. A throwaway college ("bench-<random>") is created WITHOUT statistics (the state of a
// freshly loaded college, CLAUDE.md "Planner lesson"), measured in that state, then after ANALYZE, then deleted in a `finally` block.
//
//   DATABASE_URL=<owner url of a MIGRATED database> DATABASE_APP_URL=<app url of the same database> pnpm --filter @lms/backend run bench:training
//   TRAINING_BENCH_LEARNERS (default 5000), TRAINING_BENCH_RUNS (default 5), TRAINING_BENCH_STATE=analyzed to skip the fresh phase.
//
// Everything runs as the APP role with the college set, as the API does.

const LEARNERS = Number(process.env.TRAINING_BENCH_LEARNERS ?? 5000);
const RUNS = Number(process.env.TRAINING_BENCH_RUNS ?? 5);
const QUARTERS = 4;
const ITEMS_PER_QUARTER = 15;
const QUESTIONS_PER_QUIZ = 10;
const CHUNK = 200;

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const r2 = (n: number) => Math.round(n * 100) / 100;

async function main(): Promise<void> {
  loadDotEnv();
  const ownerEnv = parseOwnerEnv();
  const appUrl = process.env.DATABASE_APP_URL ?? '';
  const owner = new pg.Client(
    connectionConfig(ownerEnv.DATABASE_URL, ownerEnv.DB_SSL, ownerEnv.DB_SSL_CA),
  );
  await owner.connect();
  const app = new pg.Client(connectionConfig(appUrl, ownerEnv.DB_SSL, ownerEnv.DB_SSL_CA));
  await app.connect();
  await app.query('SET statement_timeout = 600000');
  const lines: string[] = [];
  const say = (s: string) => {
    lines.push(s);
    console.log(s);
  };
  const suffix = randomBytes(4).toString('hex');
  const slug = `bench-${suffix}`;
  const tenantId = newId();
  try {
    // ------------------------------------------------------------------ the college
    await owner.query('BEGIN');
    await owner.query('INSERT INTO lms.tenants (id, slug, name) VALUES ($1, $2, $3)', [
      tenantId,
      slug,
      `Bench ${suffix}`,
    ]);
    const admin = newId();
    await owner.query(
      `INSERT INTO lms.users (id, email, display_name) VALUES ($1, $2, 'Bench Admin')`,
      [admin, `a@${slug}.test`],
    );
    await owner.query(
      `INSERT INTO lms.tenant_memberships (id, tenant_id, user_id, role) VALUES (lms.uuid_v7(), $1, $2, 'institution_admin')`,
      [tenantId, admin],
    );
    await owner.query(
      `INSERT INTO lms.users (id, email, display_name)
       SELECT lms.uuid_v7(), 'l' || g || '@${slug}.test', 'Learner ' || g FROM generate_series(1, ${LEARNERS}) g`,
    );
    await owner.query(
      `INSERT INTO lms.tenant_memberships (id, tenant_id, user_id, role, status)
       SELECT lms.uuid_v7(), $1, u.id, 'member', 'active' FROM lms.users u WHERE u.email LIKE 'l%@${slug}.test'`,
      [tenantId],
    );
    const yearId = newId();
    const termId = newId();
    const courseId = newId();
    await owner.query(
      `INSERT INTO lms.academic_years (id, tenant_id, label, start_date, end_date) VALUES ($1, $2, 'B', '2026-06-01', '2027-05-31')`,
      [yearId, tenantId],
    );
    await owner.query(
      `INSERT INTO lms.terms (id, tenant_id, academic_year_id, name, start_date, end_date) VALUES ($1, $2, $3, 'T1', '2026-06-01', '2026-11-30')`,
      [termId, tenantId, yearId],
    );
    await owner.query(
      `INSERT INTO lms.courses (id, tenant_id, code, title) VALUES ($1, $2, 'BENCH', 'Bench course')`,
      [courseId, tenantId],
    );
    const offerings: string[] = [];
    const quizzes: string[] = [];
    for (let q = 1; q <= QUARTERS; q++) {
      const offeringId = newId();
      const moduleId = newId();
      offerings.push(offeringId);
      await owner.query(
        `INSERT INTO lms.course_offerings (id, tenant_id, course_id, term_id, status, label) VALUES ($1, $2, $3, $4, 'published', $5)`,
        [offeringId, tenantId, courseId, termId, `Q${q}`],
      );
      await owner.query(
        `INSERT INTO lms.content_modules (id, tenant_id, offering_id, title, position, published) VALUES ($1, $2, $3, 'M', 'a', true)`,
        [moduleId, tenantId, offeringId],
      );
      await owner.query(
        `INSERT INTO lms.course_participants (id, tenant_id, offering_id, membership_id, participation, source)
         SELECT lms.uuid_v7(), m.tenant_id, $2, m.id, 'learner'::lms.participation_type, 'manual'
           FROM lms.tenant_memberships m WHERE m.tenant_id = $1 AND m.role = 'member'`,
        [tenantId, offeringId],
      );
      await owner.query(
        `INSERT INTO lms.content_items (id, tenant_id, offering_id, module_id, kind, title, position, published, required, body)
         SELECT lms.uuid_v7(), $1, $2, $3, 'text', 'Lesson ' || g, lpad(g::text, 3, '0') || 'x', true, true, '{"type":"doc","content":[]}'::jsonb
           FROM generate_series(1, ${ITEMS_PER_QUARTER}) g`,
        [tenantId, offeringId, moduleId],
      );
      const quiz = newId();
      quizzes.push(quiz);
      await owner.query(
        `INSERT INTO lms.content_items (id, tenant_id, offering_id, module_id, kind, title, position, published, required)
         VALUES ($4, $1, $2, $3, 'assessment', 'Milestone ' || $5::text, 'z', true, true)`,
        [tenantId, offeringId, moduleId, quiz, q],
      );
      await owner.query(
        `UPDATE lms.assessments SET passing_score = 50 WHERE tenant_id = $1 AND item_id = $2`,
        [tenantId, quiz],
      );
      // 90 % of the required lessons completed, one graded and released attempt per learner (score 0-10)
      await owner.query(
        `INSERT INTO lms.item_progress (tenant_id, participant_id, item_id, offering_id, status, completed_at, completed_how)
         SELECT i.tenant_id, p.id, i.id, i.offering_id, 'completed', now(), 'manual'
           FROM lms.content_items i JOIN lms.course_participants p ON p.tenant_id = i.tenant_id AND p.offering_id = i.offering_id
          WHERE i.tenant_id = $1 AND i.offering_id = $2 AND i.kind = 'text' AND random() < 0.92`,
        [tenantId, offeringId],
      );
      await owner.query(
        `INSERT INTO lms.attempts (id, tenant_id, assessment_item_id, offering_id, participant_id, attempt_no, status, started_at,
                                   deadline_at, submitted_at, submit_kind, score, max_score, graded_at, released_at)
         SELECT lms.uuid_v7(), a.tenant_id, a.item_id, a.offering_id, p.id, 1, 'graded', now(), now(), now(), 'manual',
                (random() * 10)::numeric(8, 2), 10, now(), now()
           FROM lms.assessments a JOIN lms.course_participants p ON p.tenant_id = a.tenant_id AND p.offering_id = a.offering_id
          WHERE a.tenant_id = $1 AND a.item_id = $2`,
        [tenantId, quiz],
      );
      // ten questions answered by every attempt: the rows skill evidence is computed from (without them the rollup measures nothing)
      const questions: { id: string; version: string }[] = [];
      for (let n = 0; n < QUESTIONS_PER_QUIZ; n++) {
        const q2 = { id: newId(), version: newId() };
        questions.push(q2);
        await owner.query(
          `INSERT INTO lms.questions (id, tenant_id, course_id, current_version_id, created_by) VALUES ($1, $2, $3, $4, $5)`,
          [q2.id, tenantId, courseId, q2.version, admin],
        );
        await owner.query(
          `INSERT INTO lms.question_versions (id, tenant_id, question_id, version, type, presentation, answer_key, created_by)
           VALUES ($1, $2, $3, 1, 'true_false', '{"stem":"x"}', '{"value":true}', $4)`,
          [q2.version, tenantId, q2.id, admin],
        );
      }
      await owner.query(
        `INSERT INTO lms.attempt_questions (tenant_id, attempt_id, position, assessment_item_id, question_id, question_version_id,
                                            scored_version_id, points, score)
         SELECT a.tenant_id, a.id, x.n, a.assessment_item_id, x.id, x.version, x.version, 1, (random() < 0.6)::int
           FROM lms.attempts a
          CROSS JOIN unnest($3::uuid[], $4::uuid[]) WITH ORDINALITY AS x(id, version, n)
          WHERE a.tenant_id = $1 AND a.assessment_item_id = $2`,
        [tenantId, quiz, questions.map((x) => x.id), questions.map((x) => x.version)],
      );
    }
    // the rollup rows the monitor reads (the analytics job writes them in production): one per learner and offering, 10 % of them behind
    await owner.query(
      `INSERT INTO lms.rollup_learner_offering (tenant_id, participant_id, offering_id, user_id, total_required, completed_required, behind_items,
                                                missed_deadlines, avg_score, scored_items, last_activity_at, enrolled_at, video_seconds, computed_at)
       SELECT p.tenant_id, p.id, p.offering_id, m.user_id, ${ITEMS_PER_QUARTER}, (random() * ${ITEMS_PER_QUARTER})::int,
              CASE WHEN random() < 0.1 THEN 2 ELSE 0 END, 0, NULL, 0, now(), now(), 0, now()
         FROM lms.course_participants p JOIN lms.tenant_memberships m ON m.tenant_id = p.tenant_id AND m.id = p.membership_id
        WHERE p.tenant_id = $1`,
      [tenantId],
    );
    // the program: six skills tagged on the four quizzes, four stages, one batch of everybody
    const programId = newId();
    await owner.query(
      `INSERT INTO lms.training_programs (id, tenant_id, code, title, request_key, created_by, status, final_item_id,
                                          completion_rules, level_thresholds)
       VALUES ($1, $2, 'BENCH', 'Employability', gen_random_uuid(), $3, 'active', $4,
               $5::jsonb, '[{"name":"Bronze","minPercent":50},{"name":"Silver","minPercent":65},{"name":"Gold","minPercent":80}]')`,
      [
        programId,
        tenantId,
        admin,
        quizzes[QUARTERS - 1],
        JSON.stringify({
          minLearningPercent: 85,
          mandatoryItemIds: quizzes.slice(0, QUARTERS - 1),
          finalPassed: true,
        }),
      ],
    );
    await owner.query(
      `INSERT INTO lms.skills (id, tenant_id, key, name) SELECT lms.uuid_v7(), $1, 'skill_' || g, 'Skill ' || g FROM generate_series(1, 6) g`,
      [tenantId],
    );
    await owner.query(
      `INSERT INTO lms.program_skills (tenant_id, program_id, skill_id, min_percent)
       SELECT $1, $2, s.id, 40 FROM lms.skills s WHERE s.tenant_id = $1`,
      [tenantId, programId],
    );
    await owner.query(
      `INSERT INTO lms.skill_tags (tenant_id, skill_id, target_kind, target_id, weight)
       SELECT $1, s.id, 'assessment_item', q.id, 1 + (random() * 3)::int
         FROM lms.skills s CROSS JOIN unnest($2::uuid[]) WITH ORDINALITY AS q(id, n)
        WHERE s.tenant_id = $1 AND (right(s.key, 1)::int + q.n) % 2 = 0`,
      [tenantId, quizzes],
    );
    for (let q = 0; q < QUARTERS; q++) {
      const stage = newId();
      await owner.query(
        `INSERT INTO lms.training_stages (id, tenant_id, program_id, position, title, milestone_item_id) VALUES ($1, $2, $3, $4, $5, $6)`,
        [stage, tenantId, programId, q + 1, `Quarter ${q + 1}`, quizzes[q]],
      );
      await owner.query(
        `INSERT INTO lms.stage_offerings (tenant_id, program_id, stage_id, offering_id) VALUES ($1, $2, $3, $4)`,
        [tenantId, programId, stage, offerings[q]],
      );
    }
    const batchId = newId();
    await owner.query(
      `INSERT INTO lms.training_batches (id, tenant_id, program_id, name, start_date, request_key, created_by)
       VALUES ($1, $2, $3, 'Batch 1', '2026-06-01', gen_random_uuid(), $4)`,
      [batchId, tenantId, programId, admin],
    );
    await owner.query(
      `INSERT INTO lms.batch_learners (tenant_id, batch_id, program_id, membership_id)
       SELECT $1, $2, $3, m.id FROM lms.tenant_memberships m WHERE m.tenant_id = $1 AND m.role = 'member'`,
      [tenantId, batchId, programId],
    );
    await owner.query('COMMIT');
    if (process.env.TRAINING_BENCH_KEEP === '1')
      say(`KEEP: tenant ${tenantId} program ${programId} batch ${batchId}`);
    say(
      `\n=== ${LEARNERS} learners, ${QUARTERS} quarters x ${ITEMS_PER_QUARTER} required items + 1 quiz of ${QUESTIONS_PER_QUIZ} questions, 6 skills ===`,
    );

    const timeApp = async (label: string, sql: string, params: unknown[], runs = RUNS) => {
      const t: number[] = [];
      for (let i = 0; i < runs; i++) {
        await app.query('BEGIN');
        await app.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
        const t0 = performance.now();
        await app.query(sql, params);
        t.push(performance.now() - t0);
        await app.query('ROLLBACK');
      }
      say(
        `${label.padEnd(66)} median ${r2(median(t)).toString().padStart(9)} ms   (runs: ${t.map((x) => Math.round(x)).join(', ')})`,
      );
      return median(t);
    };
    const memberships = (
      await owner.query(
        `SELECT membership_id FROM lms.batch_learners WHERE tenant_id = $1 AND batch_id = $2 ORDER BY membership_id`,
        [tenantId, batchId],
      )
    ).rows.map((r) => r.membership_id as string);
    const NOW = new Date().toISOString();

    const phase = async (name: string) => {
      say(`--- ${name}`);
      // the rollup: every learner marked dirty by the rows above is recomputed (the scheduled system job's work)
      {
        const t0 = performance.now();
        let batches = 0;
        for (;;) {
          const left = await app.query('SELECT lms.skill_rollup_run($1, $2, 500) AS n', [
            tenantId,
            NOW,
          ]);
          batches++;
          if (Number(left.rows[0].n) === 0 || batches > 1000) break;
        }
        say(
          `${'skill rollup: every learner recomputed, batches of 500'.padEnd(66)} ${r2(performance.now() - t0)} ms   (${batches} batches)`,
        );
      }
      await timeApp(
        'one learner evaluated (program_evaluate, all rules)',
        'SELECT lms.program_evaluate($1, $2, $3, $4::timestamptz)',
        [tenantId, programId, memberships[0], NOW],
        20,
      );
      // the batch job: every learner, CHUNK per transaction (what programs.evaluate_batch does), measured as ONE run and rolled back
      {
        const t0 = performance.now();
        for (let i = 0; i < memberships.length; i += CHUNK) {
          await app.query('BEGIN');
          await app.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
          for (const m of memberships.slice(i, i + CHUNK))
            await app.query('SELECT lms.program_evaluate($1, $2, $3, $4::timestamptz)', [
              tenantId,
              programId,
              m,
              NOW,
            ]);
          await app.query('COMMIT');
        }
        say(
          `${`batch job: ${memberships.length} learners evaluated, ${CHUNK} per transaction`.padEnd(66)} ${r2(performance.now() - t0)} ms`,
        );
      }
      // enrolment (migration 0083 changed both functions): each run is rolled back
      await timeApp(
        'enrolment: program_apply over the whole batch, nothing to add',
        'SELECT lms.program_apply($1, $2, NULL)',
        [tenantId, programId],
      );
      {
        const t: number[] = [];
        for (let i = 0; i < RUNS; i++) {
          await app.query('BEGIN');
          await app.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
          await app.query(
            `UPDATE lms.course_participants SET status = 'removed', removed_reason = 'manual' WHERE tenant_id = $1`,
            [tenantId],
          );
          const t0 = performance.now();
          await app.query('SELECT lms.program_apply($1, $2, NULL)', [tenantId, programId]);
          t.push(performance.now() - t0);
          await app.query('ROLLBACK');
        }
        say(
          `${'enrolment: program_apply brings back every participation'.padEnd(66)} median ${r2(median(t)).toString().padStart(9)} ms   (runs: ${t.map((x) => Math.round(x)).join(', ')})`,
        );
      }
      await timeApp(
        'enrolment: one learner removed from the batch',
        'SELECT lms.batch_learner_remove($1, $2, $3)',
        [tenantId, batchId, memberships[0]],
        20,
      );
      await timeApp(
        'monitor: first page of 50 (keyset, no filter)',
        'SELECT * FROM lms.batch_monitor($1, $2, $3::timestamptz) m ORDER BY m.membership_id LIMIT 51',
        [tenantId, batchId, NOW],
      );
      await timeApp(
        'monitor: page 50 of 100 (keyset after 2,500 learners)',
        'SELECT * FROM lms.batch_monitor($1, $2, $3::timestamptz) m WHERE m.membership_id > $4 ORDER BY m.membership_id LIMIT 51',
        [tenantId, batchId, NOW, memberships[Math.floor(memberships.length / 2)]],
      );
      await timeApp(
        'monitor: filter "eligible" (every learner computed, then filtered)',
        `SELECT * FROM lms.batch_monitor($1, $2, $3::timestamptz) m
          WHERE m.eligible AND coalesce(m.certificate_status, 'revoked') = 'revoked' ORDER BY m.membership_id LIMIT 51`,
        [tenantId, batchId, NOW],
      );
      await timeApp(
        'summary: counts for the whole batch',
        `SELECT count(*) FILTER (WHERE m.eligible), count(*) FILTER (WHERE m.behind), count(*) FROM lms.batch_monitor($1, $2, $3::timestamptz) m`,
        [tenantId, batchId, NOW],
      );
      await timeApp(
        'skill report: one learner (latest scores + weak skills)',
        'SELECT * FROM lms.learner_skill_scores WHERE tenant_id = $1 AND program_id = $2 AND membership_id = $3',
        [tenantId, programId, memberships[0]],
        20,
      );
      await timeApp(
        'skill report: the batch (per skill, aggregated over the learners)',
        `SELECT skill_id, count(*), sum(num), sum(den) FROM lms.learner_skill_scores WHERE tenant_id = $1 AND program_id = $2 GROUP BY skill_id`,
        [tenantId, programId],
      );
    };

    const analyzedOnly = process.env.TRAINING_BENCH_STATE === 'analyzed';
    if (analyzedOnly) await owner.query('ANALYZE');
    else await phase('FRESH college, no statistics');
    await owner.query('ANALYZE');
    await phase('after ANALYZE');
  } finally {
    await owner.query('ROLLBACK').catch(() => {});
    if (process.env.TRAINING_BENCH_KEEP !== '1') {
      // the cascade runs inside the caller's transaction (the questions' foreign key to their current version is deferred)
      await owner.query('BEGIN');
      await deleteTenantCascade(owner, tenantId)
        .then(() => owner.query('COMMIT'))
        .catch(async (e) => {
          console.error('cleanup failed', e);
          await owner.query('ROLLBACK');
        });
    }
  }
  await app.end();
  await owner.end();
  console.log(`\n${lines.length} lines`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
