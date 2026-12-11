import type pg from 'pg';
import type { buildApp } from '../app';
import type { Answer } from '../contracts';
import type { RequestContext } from '../core/context';
import type { CurriculumOutline } from '../modules/curriculum';
import { markdownToDoc } from './markdown';
import type { BankQuestion, Curriculum } from './types';

// Demonstration activity for a demo-* college (`--demo-activity`): its students are enrolled in the cohort and work through part of
// the Foundation level through the same services a learner uses. Deterministic, and a learner who already has attempts is skipped.

export const DEMO_LEARNERS = 30;

type App = ReturnType<typeof buildApp>;

/** The words of a rich-text document, for matching a paper's question or option back to the bank. */
const textOf = (node: unknown): string => {
  const n = node as { text?: string; content?: unknown[] };
  return `${n.text ?? ''}${(n.content ?? []).map(textOf).join('')}`;
};
const plain = (markdown: string) => textOf(markdownToDoc(markdown));

export async function demoActivity(args: {
  app: App;
  owner: pg.Client;
  content: Curriculum;
  outline: CurriculumOutline;
  ctx: RequestContext;
  batchId: string;
  log: (m: string) => void;
}): Promise<number> {
  const { app, owner, content, outline, ctx, batchId, log } = args;
  const m = app.modules;
  const tenantId = ctx.tenantId as string;
  const learners = (
    await owner.query(
      `SELECT u.membership_id, u.user_id, u.email, u.display_name,
              (SELECT count(*) FROM lms.attempts a
                 JOIN lms.course_participants cp ON cp.tenant_id = a.tenant_id AND cp.id = a.participant_id
                WHERE a.tenant_id = u.tenant_id AND a.offering_id = ANY($3) AND cp.membership_id = u.membership_id) AS attempts
         FROM lms.member_identity u
         JOIN lms.tenant_memberships t ON t.tenant_id = u.tenant_id AND t.id = u.membership_id
         JOIN lms.member_profiles p ON p.tenant_id = t.tenant_id AND p.membership_id = t.id AND p.profile_type = 'student'
        WHERE u.tenant_id = $1 AND t.status = 'active' AND t.role = 'member'
        ORDER BY u.email LIMIT $2`,
      [tenantId, DEMO_LEARNERS, outline.domains.flatMap((d) => d.levels.map((l) => l.offeringId))],
    )
  ).rows as {
    membership_id: string;
    user_id: string;
    email: string;
    display_name: string;
    attempts: string;
  }[];
  if (learners.length === 0) return 0;
  await m.programs.service.enrolLearners(
    ctx,
    batchId,
    learners.map((l) => l.membership_id),
  );

  const bank = new Map<string, BankQuestion>();
  for (const rows of content.banks.values()) for (const q of rows) bank.set(plain(q.stem), q);

  const answerFor = (
    q: { type: string; stem: unknown; options?: { id: string; text: unknown }[] },
    right: boolean,
  ): Answer | null => {
    const src = bank.get(textOf(q.stem));
    if (!src) return null;
    if (q.type === 'numeric')
      return src.numeric ? { n: src.numeric.value + (right ? 0 : 1000) } : null;
    const options = q.options ?? [];
    const correct = new Set(
      q.type === 'true_false'
        ? [src.answer ? 'True' : 'False']
        : (src.options ?? []).filter((o) => o.correct).map((o) => plain(o.text)),
    );
    const picked = options.filter((o) => correct.has(textOf(o.text)) === right);
    if (picked.length === 0) return null;
    return { o: (right ? picked : picked.slice(0, 1)).map((o) => o.id) };
  };

  let done = 0;
  for (const [i, l] of learners.entries()) {
    if (Number(l.attempts) > 0) continue;
    const learner: RequestContext = {
      ...ctx,
      userId: l.user_id,
      role: 'member',
      email: l.email,
      displayName: l.display_name,
    };
    // between a third and all of the lessons, and a score that varies with the person
    const share = 0.35 + ((i * 7) % 14) / 20;
    const skill = 0.5 + ((i * 11) % 10) / 22;
    let asked = 0;
    const takes = async (offeringId: string, itemId: string) => {
      const { attemptId } = await m.assessments.service.start(learner, offeringId, itemId);
      const paper = await m.assessments.service.readAttempt(learner, offeringId, attemptId);
      const answers = (
        paper.questions as Parameters<typeof answerFor>[0][] & { position: number }[]
      )
        .map((q) => {
          const position = (q as unknown as { position: number }).position;
          const right = ((asked++ * 37 + i * 13) % 100) / 100 < skill;
          const answer = answerFor(q, right);
          return answer ? { position, answer, rev: 1, at: Date.now() } : null;
        })
        .filter((x) => x !== null);
      await m.assessments.service.save(learner, offeringId, attemptId, { answers });
      await m.assessments.service.submit(learner, offeringId, attemptId);
    };
    // everyone starts with the first domain, so its numbers pass the staff view's minimum
    for (const domain of outline.domains.slice(0, 1 + (i % 4))) {
      const level = domain.levels[0];
      if (!level) continue;
      const lessons = level.modules.flatMap((x) => x.lessons);
      const read = Math.ceil(lessons.length * Math.min(1, share));
      for (const lesson of lessons.slice(0, read))
        await m.progress.service.mark(learner, level.offeringId, lesson.itemId, 'complete');
      let seen = 0;
      for (const mod of level.modules) {
        seen += mod.lessons.length;
        if (seen > read) break;
        await takes(level.offeringId, mod.quiz.itemId);
      }
      if (read === lessons.length) await takes(level.offeringId, level.exam.itemId);
    }
    done++;
    log(`demo learner ${done}`);
  }
  return done;
}
