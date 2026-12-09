// A training program over the demo course for the Lighthouse runs of the learner's training screens: skills, one stage, one batch
// with the demo learner. Through the real API, like demo-courses.mjs.

import { randomUUID } from 'node:crypto';
import { request } from '@playwright/test';

export async function seedProgramDemo({
  webPort,
  password,
  offeringId,
  learnerEmail,
  instructorEmail,
  ruleItemId,
  finalItemId,
}) {
  const host = `e2e-one.localhost:${webPort}`;
  const ctx = await request.newContext({
    baseURL: `http://127.0.0.1:${webPort}/api/`,
    extraHTTPHeaders: { host, origin: `http://${host}`, 'x-requested-with': 'lms' },
  });
  const call = async (method, url, data) => {
    const res = await ctx[method](url, data === undefined ? {} : { data });
    if (!res.ok())
      throw new Error(`program data (${method} ${url}): ${res.status()} ${await res.text()}`);
    return res.json();
  };
  try {
    await call('post', 'auth/login', { email: 'admin@e2e-one.test', password });
    await call('post', 'skills/defaults', {});
    const skills = (await call('get', 'skills')).items.slice(0, 3);
    const program = await call('post', 'training-programs', {
      requestKey: randomUUID(),
      code: 'LH',
      title: 'Employability program',
      description: 'Communication and reasoning, built on the programming course.',
    });
    const base = `training-programs/${program.id}`;
    await call('put', `${base}/skills`, {
      skills: skills.map((s) => ({ skillId: s.id, levels: [{ name: 'Beginner', minPercent: 0 }] })),
    });
    await call('post', `${base}/stages`, { title: 'Foundations', offeringIds: [offeringId] });
    const batch = await call('post', `${base}/batches`, {
      requestKey: randomUUID(),
      name: 'Batch A',
      startDate: '2027-01-10',
    });
    const members = await call('get', `members?q=${encodeURIComponent(learnerEmail)}`);
    await call('post', `training-batches/${batch.id}/learners`, {
      membershipIds: [members.items[0].id],
    });
    // the trainer's screens: the instructor trains the batch, and four classmates join so the batch is large enough for numbers
    const all = (await call('get', 'members?limit=100&role=member')).items;
    const teacher = (await call('get', `members?q=${encodeURIComponent(instructorEmail)}`))
      .items[0];
    const mates = all.filter((m) => m.id !== members.items[0].id && m.id !== teacher.id);
    await call('post', `training-batches/${batch.id}/learners`, {
      membershipIds: mates
        .filter((m) => m.status === 'active')
        .slice(0, 4)
        .map((m) => m.id),
    });
    await call('post', `training-batches/${batch.id}/trainers`, {
      membershipId: teacher.id,
      participation: 'instructor',
    });
    // the certificates page: one issued certificate (the learner's marked quiz is the final assessment)
    await call('patch', base, { finalItemId, completionRules: { minLearningPercent: 0 } });
    await call('post', `${base}/learners/${members.items[0].id}/evaluate`, {});
    await call('post', `${base}/learners/${members.items[0].id}/certificate`, {
      requestKey: randomUUID(),
    });
    // the overrides page: a rule that is already satisfied (a date in the past, so nothing is locked) and one override of it
    await call('post', 'auth/login', { email: instructorEmail, password });
    await call('post', `offerings/${offeringId}/unlock-rules`, {
      targetKind: 'item',
      targetId: ruleItemId,
      ruleKind: 'date',
      unlockAt: '2020-01-01T00:00:00.000Z',
    });
    const learners = (
      await call('get', `offerings/${offeringId}/participants?participation=learner&limit=50`)
    ).items;
    await call('post', `offerings/${offeringId}/unlock-overrides`, {
      participantId: learners[0].id,
      targetKind: 'item',
      targetId: ruleItemId,
      reason: 'Joined the class late',
    });
    return { programId: program.id };
  } finally {
    await ctx.dispose();
  }
}
