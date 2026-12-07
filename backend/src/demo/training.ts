import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Browser, DemoRuntime } from './runtime';

// The training side of the demo college: one employability program over both courses, two batches, skills, a placement test, a rule
// that holds a unit closed, XP with a streak (one forgiven day), leaderboards, and one issued certificate. Everything goes through
// the real routes and database functions; only the days of the demo learner's XP are moved back, as the rest of the history is.

export interface TrainingCourse {
  offeringId: string;
  courseId: string;
  teacher: Browser;
  moduleIds: string[];
  quizItemId: string;
  timedQuizItemId: string | null;
}

export async function seedTraining(args: {
  runtime: DemoRuntime;
  owner: pg.Client;
  tenantId: string;
  admin: Browser;
  courses: [TrainingCourse, TrainingCourse];
  /** the learners, the demo learner first */
  learners: { userId: string; email: string }[];
  trainerUserId: string;
  password: string;
}): Promise<void> {
  const { runtime, owner, tenantId, admin, learners, password } = args;
  const [first, second] = args.courses;

  const memberships = new Map<string, string>(
    (
      await owner.query<{ user_id: string; id: string }>(
        'SELECT user_id, id FROM lms.tenant_memberships WHERE tenant_id = $1',
        [tenantId],
      )
    ).rows.map((r) => [r.user_id, r.id]),
  );
  const membership = (userId: string) => memberships.get(userId) as string;

  // ---- skills, and which questions measure which
  await admin.post('/skills/defaults');
  const skills = new Map<string, string>(
    ((await admin.get('/skills')).items as { key: string; id: string }[]).map((s) => [s.key, s.id]),
  );
  const used = ['communication', 'logical_reasoning', 'quantitative_aptitude'];
  const tag = async (course: TrainingCourse, keys: string[]) => {
    const questions = (await course.teacher.get(`/courses/${course.courseId}/questions?limit=100`))
      .items as { id: string }[];
    for (const [n, question] of questions.entries())
      await admin.put('/skill-tags', {
        targetKind: 'question',
        targetId: question.id,
        tags: [{ skillId: skills.get(keys[n % keys.length] as string), weight: 1 }],
      });
  };
  await tag(first, ['communication', 'logical_reasoning']);
  await tag(second, ['quantitative_aptitude']);

  // ---- the program, its stages, two batches
  const program = await admin.post('/training-programs', {
    requestKey: randomUUID(),
    code: 'IRC',
    title: 'Industry readiness certificate',
    description: 'Communication, reasoning and aptitude, built on your two courses this term.',
    durationWeeks: 12,
  });
  const P = `/training-programs/${program.id}`;
  await admin.put(`${P}/skills`, {
    skills: used.map((key) => ({
      skillId: skills.get(key),
      levels: [
        { name: 'Beginner', minPercent: 0 },
        { name: 'Intermediate', minPercent: 50 },
        { name: 'Proficient', minPercent: 75 },
      ],
      minPercent: 60,
    })),
  });
  await admin.post(`${P}/stages`, { title: 'Foundations', offeringIds: [first.offeringId] });
  await admin.post(`${P}/stages`, { title: 'Applied practice', offeringIds: [second.offeringId] });
  const batches: string[] = [];
  const half = Math.ceil(learners.length / 2);
  for (const [n, group] of [learners.slice(0, half), learners.slice(half)].entries()) {
    const batch = await admin.post(`${P}/batches`, {
      requestKey: randomUUID(),
      name: `IRC batch ${n === 0 ? 'A' : 'B'}`,
      startDate: new Date(Date.now() - 49 * 86_400_000).toISOString().slice(0, 10),
    });
    await admin.post(`/training-batches/${batch.id}/learners`, {
      membershipIds: group.map((l) => membership(l.userId)),
    });
    batches.push(batch.id);
  }
  await admin.post(`/training-batches/${batches[0]}/trainers`, {
    membershipId: membership(args.trainerUserId),
    participation: 'instructor',
  });
  await admin.patch(P, {
    status: 'active',
    finalItemId: first.quizItemId,
    completionRules: { minFinalPercent: 50 },
  });
  await admin.put(`${P}/placement`, { itemId: first.timedQuizItemId });
  // the second unit of the second course opens only to those who got full marks in its unit test
  await second.teacher.post(`/offerings/${second.offeringId}/unlock-rules`, {
    targetKind: 'module',
    targetId: second.moduleIds[1],
    ruleKind: 'min_score',
    refItemId: second.quizItemId,
    minPercent: 100,
  });

  // ---- names on the leaderboard are a choice: two classmates made it, the demo learner did not
  for (const classmate of learners.slice(1, 3)) {
    const browser = runtime.browser();
    await browser.signIn(classmate.email, password);
    await browser.put('/me/leaderboard-preference', { showName: true });
  }

  // ---- XP, a streak with one forgiven day, badges, boards, scores, numbers
  await admin.get('/badges'); // the college's default badges are made on first sight
  const demo = learners[0] as { userId: string };
  // today, yesterday, (a missed day), three and four days ago
  await owner.query(
    `UPDATE lms.xp_events e
        SET occurred_at = now() - make_interval(days => d.days), not_before = now() - make_interval(days => d.days)
       FROM (SELECT source_type, source_id,
                    (ARRAY[0, 1, 3, 4])[1 + (row_number() OVER (ORDER BY source_type, source_id) - 1) % 4] AS days
               FROM lms.xp_events WHERE tenant_id = $1 AND membership_id = $2) d
      WHERE e.tenant_id = $1 AND e.membership_id = $2 AND e.source_type = d.source_type AND e.source_id = d.source_id`,
    [tenantId, membership(demo.userId)],
  );
  const until = async (sql: string) => {
    for (let round = 0; round < 20; round++) {
      const run = await owner.query<{ r: { due?: number } }>(sql, [tenantId]);
      if (!Number(run.rows[0]?.r?.due ?? 0)) return;
    }
  };
  await until('SELECT lms.xp_award_run($1, now(), 500) AS r');
  await runtime.app.modules.skills.service.refreshTenant(tenantId);

  // ---- the demo learner's certificate
  await admin.post(`${P}/learners/${membership(demo.userId)}/certificate`, {
    requestKey: randomUUID(),
  });
  await runtime.drain(tenantId, ['certificates.pdf']);
  await until('SELECT lms.xp_award_run($1, now(), 500) AS r');
  await until('SELECT lms.leaderboard_run($1, now(), 100) AS r');
  await until('SELECT lms.program_stats_run($1, now(), 3600, 100) AS r');
}
