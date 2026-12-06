// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import type { Exam } from './assessments-helpers';
import {
  addAssessment,
  addQuestion,
  fixed,
  learnerOption,
  optionId,
  posOf,
  q,
  readAttempt,
  save,
  startAttempt,
  submit,
} from './assessments-helpers';
import type { TestClient } from './client';
import { type Json, ok, uniq } from './courses-helpers';

// Shared setup of the step 15 tests (training programs, skills, batches).

export const defaultSkills = async (admin: TestClient): Promise<Record<string, Json>> => {
  ok(await admin.post('/skills/defaults'));
  const items = ok(await admin.get('/skills')).items as Json[];
  return Object.fromEntries(items.map((s) => [s.key as string, s]));
};

/** A program with one stage linked to the exam's offering, one batch, and the given members enrolled. */
export async function programWithBatch(
  admin: TestClient,
  e: Exam,
  opts: { learners: string[]; skills?: Json[]; programOver?: Json },
): Promise<{ programId: string; batchId: string; stageId: string }> {
  const p = ok(
    await admin.post('/training-programs', {
      requestKey: randomUUID(),
      code: uniq('TP').toUpperCase(),
      title: 'Employability',
      ...opts.programOver,
    }),
  );
  if (opts.skills)
    ok(await admin.put(`/training-programs/${p.id}/skills`, { skills: opts.skills }));
  const s = ok(
    await admin.post(`/training-programs/${p.id}/stages`, {
      title: 'Q1',
      offeringIds: [e.offeringId],
    }),
  );
  const b = ok(
    await admin.post(`/training-programs/${p.id}/batches`, {
      requestKey: randomUUID(),
      name: 'Batch 1',
      startDate: '2027-01-10',
    }),
  );
  ok(await admin.post(`/training-batches/${b.id}/learners`, { membershipIds: opts.learners }));
  return { programId: p.id, batchId: b.id, stageId: s.stages[0].id };
}

/**
 * A quiz of single-choice questions (points each) in the exam's offering, released at once. `answers[i]` is the label a learner picks
 * for question i (null = leaves it blank), by learner index.
 */
export async function quiz(
  e: Exam,
  specs: { stem: string; options: [string, string]; correct: 0 | 1; points: number }[],
  extra: { settings?: Json } = {},
) {
  const qs: Json[] = [];
  for (const s of specs)
    qs.push(
      await addQuestion(
        e.instructor.client,
        e.courseId,
        q.single(s.stem, [...s.options], s.correct),
      ),
    );
  const item = await addAssessment(e, {
    settings: { resultsVisibility: 'immediate', ...extra.settings },
    slots: qs.map((x, i) => fixed(x.id, specs[i]!.points)),
  });
  const take = async (learnerIndex: number, picks: (string | null)[]) => {
    const l = e.learners[learnerIndex]!;
    const s = await startAttempt(e, l, item.id);
    const a = await readAttempt(e, l, s.attemptId);
    const answers = specs.flatMap((sp, i) =>
      picks[i] == null
        ? []
        : [
            {
              position: posOf(a, sp.stem),
              answer: { o: [learnerOption(a, sp.stem, picks[i] as string)] },
              rev: 1,
              at: Date.now(),
            },
          ],
    );
    if (answers.length > 0) ok(await save(e, l, s.attemptId, answers));
    ok(await submit(e, l, s.attemptId));
    return s.attemptId;
  };
  return { item, questions: qs, take, optionId };
}
