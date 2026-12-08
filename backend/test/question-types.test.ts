// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import {
  addAssessment,
  addQuestion,
  type Exam,
  exam,
  fixed,
  posOf,
  q,
  readAttempt,
  save,
  startAttempt,
  submit,
} from './assessments-helpers';
import { rubricInput } from './assignments-helpers';
import type { TestClient } from './client';
import {
  doc,
  errorCode,
  type Json,
  loginAs,
  ok,
  type Structure,
  structure,
} from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { defaultSkills, programWithBatch } from './training-helpers';
import { wav } from './wav';

// Step 15 B: matching, ordering, fill in the blanks, listening, writing, speaking, in the existing bank and attempt engine.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let st: Structure;
let e: Exam;
let rubric: Json;

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'qt-a');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 3);
  rubric = ok(await e.instructor.client.post(`/courses/${e.courseId}/rubrics`, rubricInput()));
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

const label = (x: Json): string => x.text.content[0].content[0].text;
const idOf = (list: Json[], text: string): string => list.find((x) => label(x) === text)!.id;

async function courseFile(name: string, bytes: Buffer) {
  const c = e.instructor.client;
  const req = ok(await c.post(`/courses/${e.courseId}/files`, { name, size: bytes.length }));
  const put = await c.request('PUT', req.upload.url, {
    body: bytes,
    headers: { ...req.upload.headers, 'content-length': String(bytes.length) },
  });
  expect(put.statusCode, put.body).toBe(204);
  return { id: req.file.id as string, confirm: await c.post(`/files/${req.file.id}/confirm`) };
}

const matching = (stem: string, partialCredit: boolean): Json => ({
  type: 'matching',
  stem: doc(stem),
  partialCredit,
  pairs: [
    { left: doc('France'), right: doc('Paris') },
    { left: doc('Japan'), right: doc('Tokyo') },
    { left: doc('Egypt'), right: doc('Cairo') },
  ],
  distractors: [{ text: doc('Lima') }],
});
const ordering = (stem: string): Json => ({
  type: 'ordering',
  stem: doc(stem),
  partialCredit: true,
  sequence: ['one', 'two', 'three', 'four'].map((x) => ({ text: doc(x) })),
});
const blanks = (stem: string, over: Json = {}): Json => ({
  type: 'fill_blank',
  stem: doc(stem),
  partialCredit: true,
  blanks: [{ label: 'first', accepted: ['New Delhi', 'Delhi'] }, { accepted: ['Chennai'] }],
  ...over,
});

/** Takes the assessment with answers built from what the LEARNER was sent. */
async function take(itemId: string, who: number, answers: Record<string, (x: Json) => Json>) {
  const learner = e.learners[who]!;
  const s = await startAttempt(e, learner, itemId);
  const a = await readAttempt(e, learner, s.attemptId);
  const batch = Object.entries(answers).map(([stem, f], i) => ({
    position: posOf(a, stem),
    answer: f(a.questions.find((x: Json) => x.stem.content[0].content[0].text === stem)),
    rev: 1,
    at: i + 1,
  }));
  ok(await save(e, learner, s.attemptId, batch));
  const submitted = ok(await submit(e, learner, s.attemptId));
  return { attemptId: s.attemptId, learner, submitted, paper: a };
}
const rows = async (attemptId: string) =>
  (
    await owner.query(
      `SELECT aq.position, v.type, aq.score::text AS score, aq.manual_state AS state
         FROM lms.attempt_questions aq JOIN lms.question_versions v ON v.id = aq.scored_version_id
        WHERE aq.attempt_id = $1 ORDER BY aq.position`,
      [attemptId],
    )
  ).rows as { position: number; type: string; score: string | null; state: string }[];
const scoreOf = async (attemptId: string, type: string) =>
  Number((await rows(attemptId)).find((r) => r.type === type)!.score);

describe('the automatic types', () => {
  let item: Json;
  let m: Json;
  let o: Json;
  let b: Json;
  let strict: Json;
  beforeAll(async () => {
    const c = e.instructor.client;
    m = await addQuestion(c, e.courseId, matching('Capitals', true));
    o = await addQuestion(c, e.courseId, ordering('Count'));
    b = await addQuestion(c, e.courseId, blanks('Cities'));
    strict = await addQuestion(
      c,
      e.courseId,
      blanks('Exact', { ignoreCase: false, collapseSpace: false, partialCredit: false }),
    );
    item = await addAssessment(e, {
      title: 'Automatic',
      settings: { attemptsAllowed: 3 },
      slots: [fixed(m.id, 3), fixed(o.id, 4), fixed(b.id, 2), fixed(strict.id, 2)],
    });
  });

  it('keeps the answer out of what a learner is sent', async () => {
    const learner = e.learners[2]!;
    const s = await startAttempt(e, learner, item.id);
    const a = await readAttempt(e, learner, s.attemptId);
    const body = JSON.stringify(a);
    for (const secret of ['New Delhi', 'Chennai', '"pairs"', '"order"', '"accepted"', '"correct"'])
      expect(body, secret).not.toContain(secret);
    const match = a.questions.find((x: Json) => x.type === 'matching');
    expect(match.targets.map(label).sort()).toEqual(['Cairo', 'Lima', 'Paris', 'Tokyo']);
    const blank = a.questions.find((x: Json) => x.type === 'fill_blank');
    expect(blank.blanks).toHaveLength(2);
    // the same order of targets at every read
    const again = await readAttempt(e, learner, s.attemptId);
    expect(again.questions.find((x: Json) => x.type === 'matching').targets).toEqual(match.targets);
  });

  it('scores right answers in full, whatever the case and spacing the question allows', async () => {
    const r = await take(item.id, 0, {
      Capitals: (x) => ({
        m: {
          [idOf(x.options, 'France')]: idOf(x.targets, 'Paris'),
          [idOf(x.options, 'Japan')]: idOf(x.targets, 'Tokyo'),
          [idOf(x.options, 'Egypt')]: idOf(x.targets, 'Cairo'),
        },
      }),
      Count: (x) => ({ s: ['one', 'two', 'three', 'four'].map((n) => idOf(x.options, n)) }),
      Cities: (x) => ({ b: { [x.blanks[0].id]: '  new   DELHI ', [x.blanks[1].id]: 'chennai' } }),
      Exact: (x) => ({ b: { [x.blanks[0].id]: 'Delhi', [x.blanks[1].id]: 'Chennai' } }),
    });
    expect(r.submitted.status).toBe('graded');
    expect((await rows(r.attemptId)).map((x) => Number(x.score)).sort()).toEqual([2, 2, 3, 4]);
  });

  it('gives partial credit per part, rounded once; the strict question is all or nothing and exact', async () => {
    const r = await take(item.id, 1, {
      Capitals: (x) => ({
        m: {
          [idOf(x.options, 'France')]: idOf(x.targets, 'Paris'),
          [idOf(x.options, 'Japan')]: idOf(x.targets, 'Lima'),
        },
      }),
      // two of four in their place
      Count: (x) => ({ s: ['one', 'two', 'four', 'three'].map((n) => idOf(x.options, n)) }),
      Cities: (x) => ({ b: { [x.blanks[0].id]: 'Mumbai', [x.blanks[1].id]: 'CHENNAI' } }),
      Exact: (x) => ({ b: { [x.blanks[0].id]: 'delhi', [x.blanks[1].id]: 'Chennai' } }),
    });
    expect(await scoreOf(r.attemptId, 'matching')).toBe(1);
    expect(await scoreOf(r.attemptId, 'ordering')).toBe(2);
    const blank = (await rows(r.attemptId)).filter((x) => x.type === 'fill_blank');
    expect(blank.map((x) => Number(x.score)).sort()).toEqual([0, 1]);
  });

  it('keeps part ids through an edit and refuses a regrade when the parts changed', async () => {
    const c = e.instructor.client;
    const same = {
      type: 'ordering',
      stem: doc('Count'),
      partialCredit: false,
      sequence: o.sequence.map((p: Json) => ({ id: p.id, text: p.text })),
    };
    const v2 = ok(await c.put(`/courses/${e.courseId}/questions/${o.id}`, same));
    expect(v2.sequence.map((p: Json) => p.id)).toEqual(o.sequence.map((p: Json) => p.id));
    const url = `/offerings/${e.offeringId}/items/${item.id}/assessment/regrade`;
    const body = { questionId: o.id, action: 'rekey', toVersionId: v2.versionId, dryRun: true };
    ok(await c.post(url, body));
    const v3 = ok(
      await c.put(`/courses/${e.courseId}/questions/${o.id}`, {
        ...same,
        sequence: [...same.sequence, { text: doc('five') }],
      }),
    );
    expect(errorCode(await c.post(url, { ...body, toVersionId: v3.versionId }))).toBe(
      'options_changed',
    );
  });

  it('refuses a question whose parts are not complete', async () => {
    const c = e.instructor.client;
    for (const input of [
      { type: 'matching', stem: doc('x'), pairs: [{ left: doc('a'), right: doc('b') }] },
      { type: 'ordering', stem: doc('x'), sequence: [{ text: doc('a') }] },
      { type: 'fill_blank', stem: doc('x'), blanks: [] },
      { type: 'listening', stem: doc('x'), items: [] },
      { type: 'writing', stem: doc('x') },
      {
        type: 'ordering',
        stem: doc('x'),
        sequence: [{ id: 'abcdef', text: doc('a') }, { text: doc('b') }],
      },
    ])
      expect(errorCode(await c.post(`/courses/${e.courseId}/questions`, input))).toBe(
        'invalid_question',
      );
  });
});

describe('listening', () => {
  it('accepts only real audio of a limited length as the prompt', async () => {
    const good = await courseFile('prompt.wav', wav(2));
    expect(good.confirm.statusCode, good.confirm.body).toBe(200);
    expect(
      errorCode(
        (await courseFile('fake.mp3', Buffer.from('<html>not audio at all</html>'))).confirm,
      ),
    ).toBe('file_content_mismatch');
    expect(errorCode((await courseFile('wrong.ogg', wav(2))).confirm)).toBe(
      'file_content_mismatch',
    );
    expect(errorCode((await courseFile('long.wav', wav(901))).confirm)).toBe('audio_too_long');
  });

  it('asks several things about one recording and scores each of them', async () => {
    const audio = await courseFile('talk.wav', wav(3));
    const c = e.instructor.client;
    const question = await addQuestion(c, e.courseId, {
      type: 'listening',
      stem: doc('Listen'),
      audio: { fileId: audio.id },
      items: [
        {
          kind: 'choice',
          prompt: doc('Who speaks?'),
          options: [
            { text: doc('A pilot'), correct: true },
            { text: doc('A chef'), correct: false },
          ],
        },
        { kind: 'blank', prompt: doc('Flight number'), accepted: ['AI 202'] },
        { kind: 'text', prompt: doc('Destination'), accepted: ['Pune'] },
      ],
    });
    const item = await addAssessment(e, { title: 'Listening', slots: [fixed(question.id, 3)] });
    const r = await take(item.id, 0, {
      Listen: (x) => ({
        i: {
          [x.items[0].id]: { o: [idOf(x.items[0].options, 'A pilot')] },
          [x.items[1].id]: { t: 'ai  202' },
          [x.items[2].id]: { t: 'Goa' },
        },
      }),
    });
    expect(await scoreOf(r.attemptId, 'listening')).toBe(2);
    const sent = r.paper.questions[0];
    expect(sent.audio).toEqual({ fileId: audio.id });
    expect(JSON.stringify(r.paper)).not.toContain('AI 202');
    // the learner may fetch the prompt of a question in THEIR attempt
    ok(
      await r.learner.client.get(
        `/offerings/${e.offeringId}/attempts/${r.attemptId}/files/${audio.id}`,
      ),
    );
  });

  it('refuses an image where the audio belongs', async () => {
    const png = await courseFile(
      'p.png',
      Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from('x'),
      ]),
    );
    const res = await e.instructor.client.post(`/courses/${e.courseId}/questions`, {
      type: 'listening',
      stem: doc('x'),
      audio: { fileId: png.id },
      items: [{ kind: 'text', prompt: doc('y'), accepted: ['z'] }],
    });
    expect(errorCode(res)).toBe('invalid_file');
  });
});

describe('a limited listening prompt and its transcript (step 15 E)', () => {
  let item: Json;
  let audioId: string;
  let limited: Json;

  const plays = (who: number, attemptId: string, position: number) =>
    e.learners[who]!.client.post(
      `/offerings/${e.offeringId}/attempts/${attemptId}/questions/${position}/plays`,
    );
  const file = (who: number, attemptId: string) =>
    e.learners[who]!.client.get(
      `/offerings/${e.offeringId}/attempts/${attemptId}/files/${audioId}`,
    );
  const listening = (over: Json): Json => ({
    type: 'listening',
    stem: doc('Gate'),
    audio: { fileId: audioId },
    items: [{ kind: 'text', prompt: doc('Gate number'), accepted: ['12'] }],
    ...over,
  });

  beforeAll(async () => {
    audioId = (await courseFile('gate.wav', wav(2))).id;
    limited = await addQuestion(
      e.instructor.client,
      e.courseId,
      listening({ maxPlays: 2, transcript: 'Go to gate twelve', showTranscript: false }),
    );
    item = await addAssessment(e, {
      title: 'Limited',
      settings: { attemptsAllowed: 3 },
      slots: [fixed(limited.id, 1)],
    });
  });

  it('keeps the settings, and shows them to whoever edits the question', async () => {
    const read = ok(
      await e.instructor.client.get(`/courses/${e.courseId}/questions/${limited.id}`),
    );
    expect(read).toMatchObject({
      maxPlays: 2,
      transcript: 'Go to gate twelve',
      showTranscript: false,
    });
    const bad = await e.instructor.client.post(
      `/courses/${e.courseId}/questions`,
      listening({ showTranscript: true, transcript: '   ' }),
    );
    expect(bad.statusCode).toBe(400);
    expect(
      (
        await e.instructor.client.post(
          `/courses/${e.courseId}/questions`,
          listening({ maxPlays: 0 }),
        )
      ).statusCode,
    ).toBe(400);
  });

  it('counts every play in the database and refuses the one past the limit', async () => {
    const l = e.learners[0]!;
    const { attemptId } = await startAttempt(e, l, item.id);
    const paper = await readAttempt(e, l, attemptId);
    expect(paper.questions[0]).toMatchObject({ maxPlays: 2, playsUsed: 0 });
    // a hidden transcript is not sent
    expect(JSON.stringify(paper)).not.toContain('gate twelve');
    // the ordinary file link would be a way round the count
    expect((await file(0, attemptId)).statusCode).toBe(404);

    t.statements.reset();
    const first = ok(await plays(0, attemptId, 1));
    await t.app.modules.background.drain();
    expect(t.statements.statements.length).toBeLessThanOrEqual(2);
    expect(first).toMatchObject({ playsUsed: 1, maxPlays: 2 });
    expect(first.url).toContain('/storage/');
    expect((await readAttempt(e, l, attemptId)).questions[0].playsUsed).toBe(1);
    ok(await plays(0, attemptId, 1));
    expect(errorCode(await plays(0, attemptId, 1))).toBe('no_plays_left');
    expect((await readAttempt(e, l, attemptId)).questions[0].playsUsed).toBe(2);

    // somebody else's attempt does not exist
    expect((await plays(1, attemptId, 1)).statusCode).toBe(404);

    // after the hand-in nothing is counted and the file is part of the review
    ok(await submit(e, l, attemptId));
    expect(errorCode(await plays(0, attemptId, 1))).toBe('assessment_closed');
    ok(await file(0, attemptId));

    // ... but not while the next attempt of the same paper is open, through the old attempt either
    const second = await startAttempt(e, l, item.id);
    expect((await file(0, attemptId)).statusCode).toBe(404);
    expect((await file(0, second.attemptId)).statusCode).toBe(404);
    expect((await readAttempt(e, l, second.attemptId)).questions[0].playsUsed).toBe(0);
  });

  it('gives the last play to ONE of two requests made at once', async () => {
    const l = e.learners[1]!;
    const { attemptId } = await startAttempt(e, l, item.id);
    ok(await plays(1, attemptId, 1));
    const holder = await owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(
        'SELECT 1 FROM lms.attempt_questions WHERE attempt_id = $1 AND position = 1 FOR UPDATE',
        [attemptId],
      );
      const both = [plays(1, attemptId, 1), plays(1, attemptId, 1)];
      const started = both.map((x) => x.then((r) => r));
      await expect
        .poll(async () => {
          const r = await owner.query(
            `SELECT count(*)::int AS n FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%attempt_audio_play%'`,
          );
          return r.rows[0].n;
        })
        .toBe(2);
      await holder.query('COMMIT');
      const codes = (await Promise.all(started)).map((r) => r.statusCode).sort();
      expect(codes).toEqual([200, 409]);
    } finally {
      holder.release();
    }
  });

  it('sends a transcript the learner may open, and has nothing to count without a limit', async () => {
    const open = await addQuestion(e.instructor.client, e.courseId, {
      ...listening({ transcript: 'Platform nine', showTranscript: true }),
      stem: doc('Platform'),
    });
    const other = await addAssessment(e, { title: 'Open', slots: [fixed(open.id, 1)] });
    const l = e.learners[2]!;
    const { attemptId } = await startAttempt(e, l, other.id);
    const sent = (await readAttempt(e, l, attemptId)).questions[0];
    expect(sent.transcript).toBe('Platform nine');
    expect(sent.maxPlays).toBeUndefined();
    expect(sent.playsUsed).toBeUndefined();
    expect(errorCode(await plays(2, attemptId, 1))).toBe('audio_prompt_not_found');
    ok(await file(2, attemptId));
  });
});

describe('writing against a rubric', () => {
  let item: Json;
  let question: Json;
  const gradeUrl = (attemptId: string, position: number) =>
    `/offerings/${e.offeringId}/attempts/${attemptId}/questions/${position}/grade`;
  beforeAll(async () => {
    question = await addQuestion(e.instructor.client, e.courseId, {
      type: 'writing',
      stem: doc('Write'),
      rubricId: rubric.id,
      maxWords: 200,
    });
    const auto = await addQuestion(e.instructor.client, e.courseId, q.tf('Sure', true));
    item = await addAssessment(e, {
      title: 'Writing',
      settings: { attemptsAllowed: 2, passingScore: 50 },
      slots: [fixed(question.id, 10), fixed(auto.id, 1)],
    });
  });

  const level = (criterion: number, title: string) =>
    rubric.criteria[criterion].levels.find((l: Json) => l.title === title).id as string;

  it('waits for a person: pending review, no score for anyone who counts scores', async () => {
    const r = await take(item.id, 0, { Write: () => ({ t: 'An answer' }) });
    expect(r.submitted.status).toBe('submitted');
    const me = ok(
      await r.learner.client.get(`/offerings/${e.offeringId}/items/${item.id}/assessment/me`),
    );
    expect(me.attempts[0]).toMatchObject({
      status: 'submitted',
      score: null,
      pendingGrading: true,
    });
    const counted = await owner.query(
      'SELECT * FROM lms.assessment_final_scores($1, $2) WHERE item_id = $3',
      [A.tenantId, e.offeringId, item.id],
    );
    expect(counted.rows.filter((x) => Number(x.attempts_graded) > 0)).toEqual([]);
    // the learner sees what they are judged on
    expect(r.paper.questions.find((x: Json) => x.type === 'writing').criteria).toHaveLength(2);

    const position = posOf(r.paper, 'Write');
    const url = gradeUrl(r.attemptId, position);
    const trainer = e.assistant.client;
    expect(errorCode(await trainer.put(url, { score: 5 }))).toBe('rubric_required');
    expect(errorCode(await trainer.put(url, {}))).toBe('invalid_grade');
    expect(
      errorCode(
        await trainer.put(url, { rubric: { [rubric.criteria[0].id]: level(0, 'Adequate') } }),
      ),
    ).toBe('rubric_invalid');
    expect(
      errorCode(
        await trainer.put(url, {
          rubric: {
            [rubric.criteria[0].id]: level(1, 'Good'),
            [rubric.criteria[1].id]: level(1, 'Good'),
          },
        }),
      ),
    ).toBe('rubric_invalid');
    // 5 of 10 and 5 of 5: 10 points x 10 / 15 = 6.67
    const graded = ok(
      await trainer.put(url, {
        rubric: {
          [rubric.criteria[0].id]: level(0, 'Adequate'),
          [rubric.criteria[1].id]: level(1, 'Good'),
        },
      }),
    );
    expect(graded).toMatchObject({ score: 6.67, attemptStatus: 'graded', pendingManual: 0 });
    const result = ok(
      await r.learner.client.get(`/offerings/${e.offeringId}/attempts/${r.attemptId}/result`),
    );
    const answer = result.questions.find((x: Json) => x.type === 'writing');
    expect(answer.rubric[rubric.criteria[0].id]).toMatchObject({ points: 5 });
  });

  it('is "awaiting review" for the completion evaluator and no skill evidence until graded, then the exact fraction', async () => {
    const skill = (await defaultSkills(admin)).communication!;
    ok(
      await admin.put('/skill-tags', {
        targetKind: 'question',
        targetId: question.id,
        tags: [{ skillId: skill.id, weight: 2 }],
      }),
    );
    const learner = e.learners[2]!;
    const pg = await programWithBatch(admin, e, {
      learners: [learner.membershipId],
      skills: [{ skillId: skill.id, minPercent: 60, levels: [{ name: 'Base', minPercent: 0 }] }],
    });
    ok(
      await admin.patch(`/training-programs/${pg.programId}`, {
        finalItemId: item.id,
        completionRules: { mandatoryItemIds: [item.id], finalPassed: true, minFinalPercent: 50 },
        levelThresholds: [{ name: 'Bronze', minPercent: 60 }],
      }),
    );
    const r = await take(item.id, 2, { Write: () => ({ t: 'Waiting' }) });
    const evaluate = async () =>
      ok(
        await admin.post(
          `/training-programs/${pg.programId}/learners/${learner.membershipId}/evaluate`,
        ),
      );
    const reasons = (x: Json) =>
      Object.fromEntries((x.rules as Json[]).map((y) => [y.rule, y.reason]));
    const before = await evaluate();
    expect(reasons(before)).toMatchObject({
      mandatory_assessment: 'awaiting review',
      final_passed: 'awaiting review',
      minimum_final_score: 'awaiting review',
      level: 'awaiting review',
      skill_proficiency: 'no evidence yet',
    });
    expect(before).toMatchObject({ eligible: false, level: null });

    ok(
      await e.assistant.client.put(gradeUrl(r.attemptId, posOf(r.paper, 'Write')), {
        rubric: {
          [rubric.criteria[0].id]: level(0, 'Adequate'),
          [rubric.criteria[1].id]: level(1, 'Good'),
        },
      }),
    );
    const after = await evaluate();
    // 6.67 of 11: the unanswered question is a plain zero
    expect(after).toMatchObject({ eligible: true, level: 'Bronze' });
    // the skill is judged on the tagged question alone: 2 x 6.67 / (2 x 10)
    const rule = (after.rules as Json[]).find((x) => x.rule === 'skill_proficiency')!;
    expect(rule.actual).toMatchObject({ percent: 66.7 });
  });

  it('an empty answer is a plain zero, not a queue entry', async () => {
    const r = await take(item.id, 1, { Write: () => ({ t: '   ' }) });
    expect(r.submitted.status).toBe('graded');
  });
});
