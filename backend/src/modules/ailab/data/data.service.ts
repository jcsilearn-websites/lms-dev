import type { Readable } from 'node:stream';
import type {
  DataAnswerKey,
  DataAttempt,
  DataAttemptBody,
  DataAttemptList,
  DataAttemptResponse,
  DataChallengeDetail,
  DataChallengeList,
  DataChallengePatch,
  DataLeaderboard,
  DataManagedChallenge,
  DataManagedList,
} from '../../../contracts';
import { DATA_LIMITS } from '../../../contracts';
import { can } from '../../../core/authz';
import type { RequestContext } from '../../../core/context';
import { ForbiddenError } from '../../../core/errors';
import { newId } from '../../../core/uuid';
import type { Database } from '../../../db/client';
import { isUniqueViolation, pgConstraint } from '../../../db/pg-errors';
import type { AuditService } from '../../audit';
import {
  AilabDisabledError,
  AttemptsExhaustedError,
  DataAnswersInvalidError,
  DataChallengeExistsError,
  DataChallengeNotFoundError,
  DataFileNotFoundError,
  DefinitionNotFoundError,
  MemberNotFoundError,
  NotAMemberError,
} from '../ailab.errors';
import type { SeededEngine } from '../seeded/engine';
import { definitionOf, definitions } from '../seeded/registry';
import type { AttemptRow, DataRepository, Row } from './data.repository';

const iso = (v: unknown): string => (v instanceof Date ? v : new Date(v as string)).toISOString();
const textOnly = (v: unknown): string => String(v ?? '');

export function createDataService(deps: {
  db: Pick<Database, 'withTenant' | 'withoutTenant'>;
  dataRepo: DataRepository;
  engine: SeededEngine;
  auditService: Pick<AuditService, 'recordIn'>;
  clock?: () => Date;
}) {
  const { db, dataRepo: repo, engine, auditService: audit } = deps;
  const clock = deps.clock ?? (() => new Date());

  const tenantOf = (ctx: RequestContext): string => {
    if (!ctx.tenantId || !can(ctx, 'ailab.use')) throw new ForbiddenError();
    return ctx.tenantId;
  };
  const manager = (ctx: RequestContext): string => {
    if (!ctx.tenantId || !can(ctx, 'ailab.manage')) throw new ForbiddenError();
    return ctx.tenantId;
  };
  function gate(g: { membershipId: string | null; settings: Row }): string {
    if (!g.membershipId) throw new NotAMemberError();
    if (g.settings.enabled !== true) throw new AilabDisabledError();
    return g.membershipId;
  }

  const attemptView = (a: AttemptRow): DataAttempt => ({
    id: a.id,
    correct: Number(a.correct),
    total: Number(a.total),
    score: Number(a.score),
    perfect: Number(a.score) === 100,
    results: a.results,
    createdAt: iso(a.createdAt),
  });
  const hintsOf = (key: string) =>
    (definitionOf(key)?.hints ?? []).map((h) => ({ questionId: h.questionId, text: h.text }));
  const left = (cap: number, used: number) => Math.max(0, cap - used);

  /** the member's view of one PUBLISHED challenge, after the member and the switch were checked */
  async function learnerContext(ctx: RequestContext, challengeId: string, withAttempts = false) {
    const t = tenantOf(ctx);
    const g = await db.withTenant(t, (tx) =>
      repo.context(tx, t, ctx.userId, challengeId, withAttempts),
    );
    const me = gate(g);
    if (g.challenge?.status !== 'published') throw new DataChallengeNotFoundError();
    return { t, me, g, challenge: g.challenge };
  }

  return {
    async list(ctx: RequestContext): Promise<DataChallengeList> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) => repo.list(tx, t, ctx.userId));
      gate(g);
      return {
        items: (g.rows as Row[]).map((r) => ({
          id: r.id as string,
          key: r.key as string,
          title: r.title as string,
          attemptsCap: Number(r.attemptsCap),
          attemptsLeft: left(Number(r.attemptsCap), Number(r.used)),
          bestScore: r.bestScore === null ? null : Number(r.bestScore),
        })),
      };
    },

    async detail(ctx: RequestContext, challengeId: string): Promise<DataChallengeDetail> {
      const { t, me, g, challenge } = await learnerContext(ctx, challengeId);
      const def = definitionOf(challenge.key);
      if (!def) throw new DataChallengeNotFoundError();
      return {
        id: challenge.id,
        key: challenge.key,
        title: challenge.title,
        brief: challenge.brief,
        attemptsCap: challenge.attemptsCap,
        attemptsLeft: left(challenge.attemptsCap, g.used),
        bestScore: g.bestScore,
        files: def.fileNames.map((name) => ({ name })),
        questions: engine.questions(t, me, challenge.key) as DataChallengeDetail['questions'],
        hints: g.perfect ? hintsOf(challenge.key) : null,
      };
    },

    /** one generated file (the bytes are regenerated from the member's seed, never stored) */
    async file(ctx: RequestContext, challengeId: string, name: string) {
      const { t, me, challenge } = await learnerContext(ctx, challengeId);
      const ds = engine.dataset(t, me, challenge.key);
      const f = ds.files.find((x) => x.name === name);
      if (!f) throw new DataFileNotFoundError();
      return {
        name: f.name,
        contentType: f.contentType,
        content: f.content,
        etag: engine.etag(t, me, challenge.key, f.name),
      };
    },
    async zip(
      ctx: RequestContext,
      challengeId: string,
    ): Promise<{ name: string; stream: Readable; etag: string }> {
      const { t, me, challenge } = await learnerContext(ctx, challengeId);
      const ds = engine.dataset(t, me, challenge.key);
      return {
        name: `${challenge.key}-data.zip`,
        stream: engine.zip(ds.files),
        etag: engine.etag(t, me, challenge.key),
      };
    },

    async attempt(
      ctx: RequestContext,
      challengeId: string,
      body: DataAttemptBody,
    ): Promise<DataAttemptResponse> {
      const t = tenantOf(ctx);
      const answers: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.answers)) {
        const s = v.trim();
        if (s !== '') answers[k] = s;
      }
      for (let tries = 0; ; tries++) {
        try {
          return await db.withTenant(t, async (tx) => {
            const g = await repo.context(tx, t, ctx.userId, challengeId, false);
            const me = gate(g);
            if (g.challenge?.status !== 'published') throw new DataChallengeNotFoundError();
            const def = definitionOf(g.challenge.key);
            if (!def) throw new DataChallengeNotFoundError();
            const known = new Set(def.questions.map((q) => q.id));
            const unknown = Object.keys(answers).find((k) => !known.has(k));
            if (unknown)
              throw new DataAnswersInvalidError(
                'One of the answers does not belong to this challenge',
              );
            if (Object.keys(answers).length === 0)
              throw new DataAnswersInvalidError('Answer at least one question');
            const results = engine.grade(t, me, g.challenge.key, answers);
            const correct = results.filter((r) => r.correct).length;
            const total = results.length;
            const rec = await repo.recordAttempt(tx, t, {
              id: newId(),
              challengeId,
              membershipId: me,
              requestKey: body.requestKey,
              answers,
              results,
              correct,
              total,
              score: Math.round((100 * correct) / total),
              definitionVersion: def.version,
              seedVersion: engine.seedVersion,
              now: clock(),
            });
            if (rec.outcome === 'exhausted' || !rec.attempt) throw new AttemptsExhaustedError();
            const used = rec.used ?? g.used;
            const view = attemptView(rec.attempt);
            return {
              attempt: view,
              attemptsLeft: left(g.challenge.attemptsCap, used),
              replayed: rec.outcome === 'existing',
              hints: view.perfect || g.perfect ? hintsOf(g.challenge.key) : null,
            };
          });
        } catch (err) {
          // a twin request with the same key won the unique key: the whole transaction (counter included) rolled back; ask again once
          if (
            tries === 0 &&
            isUniqueViolation(err) &&
            pgConstraint(err) === 'ailab_data_attempts_key'
          )
            continue;
          throw err;
        }
      }
    },

    async attempts(ctx: RequestContext, challengeId: string): Promise<DataAttemptList> {
      const { g, challenge } = await learnerContext(ctx, challengeId, true);
      return {
        items: g.attempts.slice(0, DATA_LIMITS.attemptsListed).map(attemptView),
        attemptsLeft: left(challenge.attemptsCap, g.used),
      };
    },

    async leaderboard(ctx: RequestContext, challengeId: string): Promise<DataLeaderboard> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) =>
        repo.leaderboard(tx, t, ctx.userId, challengeId, DATA_LIMITS.boardRows),
      );
      gate(g);
      if (!g.exists) throw new DataChallengeNotFoundError();
      const items = g.rows.map((r) => ({
        rank: Number(r.rank),
        name: typeof r.name === 'string' && r.name ? r.name : `Learner ${r.rank}`,
        score: Number(r.score),
        attempts: Number(r.attempts),
        me: r.me === true,
      }));
      const mine = items.find((i) => i.me);
      return {
        total: g.total,
        items: items.filter((i) => i.rank <= DATA_LIMITS.boardRows),
        mine: mine ? { rank: mine.rank, score: mine.score } : null,
      };
    },

    // ------------------------------------------------------------------ staff
    async managedList(ctx: RequestContext): Promise<DataManagedList> {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        gate(await repo.member(tx, t, ctx.userId));
        const rows = await repo.managedList(tx, t);
        const have = new Set(rows.map((r) => r.key as string));
        return {
          items: rows.map(managedView),
          available: definitions('data')
            .filter((d) => !have.has(d.key))
            .map((d) => ({ key: d.key, title: d.title })),
        };
      });
    },

    async install(ctx: RequestContext, key: string): Promise<DataManagedChallenge> {
      const t = manager(ctx);
      const def = definitionOf(key);
      if (def?.domain !== 'data') throw new DefinitionNotFoundError();
      const id = newId();
      try {
        return await db.withTenant(t, async (tx) => {
          const me = gate(await repo.member(tx, t, ctx.userId));
          await repo.insertChallenge(tx, t, {
            id,
            key,
            title: def.title,
            brief: def.brief,
            createdBy: me,
            now: clock(),
          });
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.data_challenge_installed',
            targetType: 'ailab_data_challenge',
            targetId: id,
            metadata: { key },
          });
          return managedView((await repo.managedOne(tx, t, id)) as Row);
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw new DataChallengeExistsError();
        throw err;
      }
    },

    async patch(
      ctx: RequestContext,
      id: string,
      patch: DataChallengePatch,
    ): Promise<DataManagedChallenge> {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        gate(await repo.member(tx, t, ctx.userId));
        const cur = await repo.managedOne(tx, t, id);
        if (!cur) throw new DataChallengeNotFoundError();
        const next = {
          title: (patch.title ?? textOnly(cur.title)).trim(),
          brief: patch.brief ?? textOnly(cur.brief),
          attemptsCap: patch.attemptsCap ?? Number(cur.attemptsCap),
          status: patch.status ?? textOnly(cur.status),
        };
        await repo.updateChallenge(tx, t, id, { ...next, now: clock() });
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'ailab.data_challenge_changed',
          targetType: 'ailab_data_challenge',
          targetId: id,
          metadata: { fields: Object.keys(patch).sort(), status: next.status },
        });
        return managedView((await repo.managedOne(tx, t, id)) as Row);
      });
    },

    /**
     * A trainer checks ONE member's answers: the expected values of that member's own dataset. The only place an expected value leaves the
     * server, so it is staff-only and AUDITED (ids only) in the same transaction.
     */
    async answerKey(
      ctx: RequestContext,
      challengeId: string,
      memberId: string,
    ): Promise<DataAnswerKey> {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        gate(await repo.member(tx, t, ctx.userId));
        const k = await repo.keyContext(tx, t, challengeId, memberId);
        if (!k.key) throw new DataChallengeNotFoundError();
        if (k.memberName === null) throw new MemberNotFoundError();
        const def = definitionOf(k.key);
        if (!def) throw new DataChallengeNotFoundError();
        const expected = engine.answerKey(t, memberId, k.key);
        const texts = engine.questions(t, memberId, k.key);
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'ailab.answer_key_viewed',
          targetType: 'ailab_data_challenge',
          targetId: challengeId,
          metadata: { challengeId, memberId },
        });
        return {
          member: { membershipId: memberId, name: k.memberName },
          definitionVersion: def.version,
          seedVersion: engine.seedVersion,
          questions: texts.map((q) => ({ id: q.id, text: q.text, expected: expected[q.id] ?? '' })),
          latestAttempt: k.latest
            ? {
                answers: k.latest.answers as Record<string, string>,
                score: Number(k.latest.score),
                createdAt: iso(k.latest.createdAt),
              }
            : null,
        };
      });
    },
  };

  function managedView(r: Row): DataManagedChallenge {
    return {
      id: r.id as string,
      key: r.key as string,
      title: r.title as string,
      brief: r.brief as string,
      status: r.status as DataManagedChallenge['status'],
      attemptsCap: Number(r.attemptsCap),
      definitionVersion: definitionOf(r.key as string)?.version ?? 0,
      attempts: Number(r.attempts),
      updatedAt: iso(r.updatedAt),
    };
  }
}
export type DataService = ReturnType<typeof createDataService>;
