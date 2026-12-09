import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type {
  SecurityAttempt,
  SecurityAttemptBody,
  SecurityAttemptList,
  SecurityAttemptResponse,
  SecurityChallengeDetail,
  SecurityChallengeList,
  SecurityFlagResponse,
  SecurityManagedChallenge,
  SecurityManagedList,
  SecurityRules,
} from '../../../contracts';
import { SECURITY_LIMITS, SECURITY_RULES, SECURITY_RULES_VERSION } from '../../../contracts';
import { can } from '../../../core/authz';
import type { RequestContext } from '../../../core/context';
import { BadRequestError, ForbiddenError } from '../../../core/errors';
import { newId } from '../../../core/uuid';
import type { Database } from '../../../db/client';
import { isUniqueViolation, pgConstraint } from '../../../db/pg-errors';
import type { AuditService } from '../../audit';
import {
  AilabDisabledError,
  AttemptsExhaustedError,
  DataAnswersInvalidError,
  DataFileNotFoundError,
  DefinitionNotFoundError,
  MemberNotFoundError,
  NotAMemberError,
  PuzzleNotFoundError,
  SecurityChallengeExistsError,
  SecurityChallengeNotFoundError,
  SecurityRulesRequiredError,
  SecurityRulesVersionError,
} from '../ailab.errors';
import type { SeededEngine } from '../seeded/engine';
import { createRng, deriveSeed } from '../seeded/prng';
import { definitionOf } from '../seeded/registry';
import type { GeneratedFile } from '../seeded/types';
import {
  answerIds,
  explanationOf,
  grade as gradeCode,
  type Paper,
  paperFor,
  publicPaper,
  solvedSnippets,
  VULN_CLASSES,
} from './code-review';
import {
  FLAG_LOCK_MINUTES,
  FLAG_WRONG_LIMIT,
  flagFiles,
  flagMatches,
  flagOf,
  PUZZLES,
} from './flags';
import { SECURITY_DEFINITIONS, securityDefinitionOf } from './security.registry';
import type { AttemptRow, GuessRow, Row, SecurityRepository } from './security.repository';

const iso = (v: unknown): string => (v instanceof Date ? v : new Date(v as string)).toISOString();
const textOnly = (v: unknown): string => String(v ?? '');
const left = (cap: number, used: number) => Math.max(0, cap - used);

class FlagsHaveNoFormError extends BadRequestError {
  constructor() {
    super('answers_invalid', 'This challenge has no answer form: enter each flag under its puzzle');
  }
}

export function createSecurityService(deps: {
  db: Pick<Database, 'withTenant' | 'withoutTenant'>;
  secRepo: SecurityRepository;
  engine: SeededEngine;
  /** the seed secret and version: the code-review paper and the flags are functions of them (never stored) */
  secret: string;
  seedVersion: number;
  auditService: Pick<AuditService, 'recordIn'>;
  clock?: () => Date;
}) {
  const { db, secRepo: repo, engine, auditService: audit, secret, seedVersion } = deps;
  const clock = deps.clock ?? (() => new Date());

  const tenantOf = (ctx: RequestContext): string => {
    if (!ctx.tenantId || !can(ctx, 'ailab.use')) throw new ForbiddenError();
    return ctx.tenantId;
  };
  const manager = (ctx: RequestContext): string => {
    if (!ctx.tenantId || !can(ctx, 'ailab.manage')) throw new ForbiddenError();
    return ctx.tenantId;
  };
  const staffGate = (g: { membershipId: string | null; settings: Row }): string => {
    if (!g.membershipId) throw new NotAMemberError();
    if (g.settings.enabled !== true) throw new AilabDisabledError();
    return g.membershipId;
  };
  /** the member, the college switch, then the rules of engagement: in this order, on EVERY security route but the rules themselves */
  const gate = (g: { membershipId: string | null; settings: Row; acked: boolean }): string => {
    const me = staffGate(g);
    if (!g.acked) throw new SecurityRulesRequiredError();
    return me;
  };

  const rngOf = (t: string, me: string, key: string) =>
    createRng(deriveSeed(secret, t, me, key, seedVersion));
  const paperOf = (t: string, me: string, key: string): Paper => paperFor(rngOf(t, me, key));
  const filesOf = (t: string, me: string, key: string, kind: string): GeneratedFile[] => {
    if (kind === 'logs') return engine.dataset(t, me, key).files;
    if (kind === 'flags') return flagFiles(secret, t, me, key, rngOf(t, me, key));
    return [];
  };
  const etagOf = (t: string, me: string, key: string, name: string): string => {
    const h = createHash('sha256')
      .update(deriveSeed(secret, t, me, key, seedVersion))
      .update(`|v${securityDefinitionOf(key)?.version ?? 0}|${name}`)
      .digest('hex')
      .slice(0, 32);
    return `"${h}"`;
  };

  const attemptView = (a: AttemptRow): SecurityAttempt => ({
    id: a.id,
    correct: Number(a.correct),
    total: Number(a.total),
    score: Number(a.score),
    perfect: Number(a.score) === 100,
    results: a.results,
    createdAt: iso(a.createdAt),
  });

  const lockedNow = (g: GuessRow | undefined | null, now: Date): string | null =>
    g?.lockedUntil && new Date(g.lockedUntil).getTime() > now.getTime() ? iso(g.lockedUntil) : null;

  /** the member's view of one PUBLISHED challenge, after the member, the switch and the rules were checked */
  async function learnerContext(ctx: RequestContext, challengeId: string, withAttempts = false) {
    const t = tenantOf(ctx);
    const g = await db.withTenant(t, (tx) =>
      repo.context(tx, t, ctx.userId, SECURITY_RULES_VERSION, challengeId, withAttempts),
    );
    const me = gate(g);
    if (g.challenge?.status !== 'published') throw new SecurityChallengeNotFoundError();
    return { t, me, g, challenge: g.challenge };
  }

  return {
    // ------------------------------------------------------------------ the rules of engagement
    async rules(ctx: RequestContext): Promise<SecurityRules> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) =>
        repo.rules(tx, t, ctx.userId, SECURITY_RULES_VERSION),
      );
      staffGate(g);
      return {
        version: SECURITY_RULES_VERSION,
        title: SECURITY_RULES.title,
        points: [...SECURITY_RULES.points],
        accepted: g.acceptedAt !== null,
        acceptedAt: g.acceptedAt === null ? null : iso(g.acceptedAt),
      };
    },
    async acceptRules(ctx: RequestContext, version: number): Promise<SecurityRules> {
      const t = tenantOf(ctx);
      if (version !== SECURITY_RULES_VERSION) throw new SecurityRulesVersionError();
      const at = await db.withTenant(t, async (tx) => {
        const g = await repo.rules(tx, t, ctx.userId, version);
        const me = staffGate(g);
        const r = await repo.accept(tx, t, me, version, clock());
        if (r.recorded) {
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.security_rules_accepted',
            targetType: 'ailab_security_rules',
            targetId: me,
            metadata: { version },
          });
        }
        return r.acceptedAt;
      });
      return {
        version,
        title: SECURITY_RULES.title,
        points: [...SECURITY_RULES.points],
        accepted: true,
        acceptedAt: iso(at),
      };
    },

    // ------------------------------------------------------------------ learner
    async list(ctx: RequestContext): Promise<SecurityChallengeList> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) =>
        repo.list(tx, t, ctx.userId, SECURITY_RULES_VERSION),
      );
      gate(g);
      return {
        items: (g.rows as Row[]).map((r) => ({
          id: r.id as string,
          key: r.key as string,
          kind: r.kind as SecurityChallengeDetail['kind'],
          title: r.title as string,
          attemptsCap: Number(r.attemptsCap),
          attemptsLeft: left(Number(r.attemptsCap), Number(r.used)),
          bestScore: r.bestScore === null ? null : Number(r.bestScore),
        })),
      };
    },

    async detail(ctx: RequestContext, challengeId: string): Promise<SecurityChallengeDetail> {
      const { t, me, g, challenge } = await learnerContext(ctx, challengeId, true);
      const kind = challenge.kind as SecurityChallengeDetail['kind'];
      const now = clock();
      const base = {
        id: challenge.id,
        key: challenge.key,
        kind,
        title: challenge.title,
        brief: challenge.brief,
        attemptsCap: challenge.attemptsCap,
        attemptsLeft: left(challenge.attemptsCap, g.used),
        bestScore: g.bestScore,
        files: [] as { name: string }[],
        questions: [] as SecurityChallengeDetail['questions'],
        classes: [] as { id: string; label: string }[],
        snippets: [] as SecurityChallengeDetail['snippets'],
        puzzles: [] as SecurityChallengeDetail['puzzles'],
      };
      if (kind === 'logs') {
        const def = definitionOf(challenge.key);
        if (!def) throw new SecurityChallengeNotFoundError();
        base.files = def.fileNames.map((name) => ({ name }));
        base.questions = engine.questions(
          t,
          me,
          challenge.key,
        ) as SecurityChallengeDetail['questions'];
      } else if (kind === 'code_review') {
        const paper = paperOf(t, me, challenge.key);
        const open = g.used >= challenge.attemptsCap;
        const solved = solvedSnippets(g.attempts);
        base.classes = VULN_CLASSES.map((c) => ({ id: c.id, label: c.label }));
        base.snippets = publicPaper(paper).map((s) => ({
          ...s,
          code: [...s.code],
          options: [...s.options],
          explanation: open || solved.has(s.id) ? explanationOf(paper, s.id) : null,
        }));
      } else if (kind === 'flags') {
        base.files = [...new Set(PUZZLES.flatMap((p) => p.files))].map((name) => ({ name }));
        const solvedCount = g.guesses.filter((x) => x.solvedAt).length;
        base.bestScore =
          solvedCount === 0 ? null : solvedCount * (100 / SECURITY_LIMITS.puzzlesPerChallenge);
        const byId = new Map(g.guesses.map((x) => [x.puzzleId, x]));
        base.puzzles = PUZZLES.map((p) => {
          const row = byId.get(p.id);
          const locked = lockedNow(row, now);
          return {
            id: p.id,
            title: p.title,
            description: p.description,
            files: [...p.files],
            solved: !!row?.solvedAt,
            lockedUntil: locked,
            guessesLeft: locked ? 0 : FLAG_WRONG_LIMIT - (row?.wrongCount ?? 0),
          };
        });
      }
      return base;
    },

    /** one generated file of mine (regenerated from my seed, never stored) */
    async file(ctx: RequestContext, challengeId: string, name: string) {
      const { t, me, challenge } = await learnerContext(ctx, challengeId);
      const f = filesOf(t, me, challenge.key, challenge.kind).find((x) => x.name === name);
      if (!f) throw new DataFileNotFoundError();
      return {
        name: f.name,
        contentType: f.contentType,
        content: f.content,
        etag: etagOf(t, me, challenge.key, f.name),
      };
    },
    async zip(
      ctx: RequestContext,
      challengeId: string,
    ): Promise<{ name: string; stream: Readable; etag: string }> {
      const { t, me, challenge } = await learnerContext(ctx, challengeId);
      const files = filesOf(t, me, challenge.key, challenge.kind);
      if (files.length === 0) throw new DataFileNotFoundError();
      return {
        name: `${challenge.key}-files.zip`,
        stream: engine.zip(files),
        etag: etagOf(t, me, challenge.key, 'zip'),
      };
    },

    async attempt(
      ctx: RequestContext,
      challengeId: string,
      body: SecurityAttemptBody,
    ): Promise<SecurityAttemptResponse> {
      const t = tenantOf(ctx);
      const answers: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.answers)) {
        const s = v.trim();
        if (s !== '') answers[k] = s;
      }
      for (let tries = 0; ; tries++) {
        try {
          return await db.withTenant(t, async (tx) => {
            const g = await repo.context(
              tx,
              t,
              ctx.userId,
              SECURITY_RULES_VERSION,
              challengeId,
              true,
            );
            const me = gate(g);
            const ch = g.challenge;
            if (ch?.status !== 'published') throw new SecurityChallengeNotFoundError();
            const def = securityDefinitionOf(ch.key);
            if (!def) throw new SecurityChallengeNotFoundError();
            if (ch.kind === 'flags' || ch.kind === 'phishing') throw new FlagsHaveNoFormError();
            let known: Set<string>;
            let paper: Paper | null = null;
            if (ch.kind === 'logs') {
              known = new Set((definitionOf(ch.key)?.questions ?? []).map((q) => q.id));
            } else {
              paper = paperOf(t, me, ch.key);
              known = new Set(answerIds(paper));
            }
            if (Object.keys(answers).some((k) => !known.has(k)))
              throw new DataAnswersInvalidError(
                'One of the answers does not belong to this challenge',
              );
            if (Object.keys(answers).length === 0)
              throw new DataAnswersInvalidError('Answer at least one question');
            let results: { id: string; correct: boolean }[];
            if (paper) results = gradeCode(paper, answers).results;
            else results = engine.grade(t, me, ch.key, answers);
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
            let explanations: { snippetId: string; text: string }[] = [];
            if (paper) {
              const solved = solvedSnippets([...g.attempts, { results: view.results }]);
              const exhausted = used >= ch.attemptsCap;
              explanations = paper.snippets
                .filter((s) => exhausted || solved.has(s.id))
                .map((s) => ({ snippetId: s.id, text: s.explanation }));
            }
            return {
              attempt: view,
              attemptsLeft: left(ch.attemptsCap, used),
              replayed: rec.outcome === 'existing',
              explanations,
            };
          });
        } catch (err) {
          // a twin request with the same key won the unique key: the whole transaction (counter included) rolled back; ask again once
          if (
            tries === 0 &&
            isUniqueViolation(err) &&
            pgConstraint(err) === 'ailab_security_attempts_key'
          )
            continue;
          throw err;
        }
      }
    },

    async attempts(ctx: RequestContext, challengeId: string): Promise<SecurityAttemptList> {
      const { g, challenge } = await learnerContext(ctx, challengeId, true);
      return {
        items: g.attempts.slice(0, SECURITY_LIMITS.attemptsListed).map(attemptView),
        attemptsLeft: left(challenge.attemptsCap, g.used),
      };
    },

    /** a flag guess: compared in constant time with the recomputed flag; ten wrong guesses lock the puzzle for fifteen minutes */
    async flag(
      ctx: RequestContext,
      challengeId: string,
      puzzleId: string,
      guess: string,
    ): Promise<SecurityFlagResponse> {
      const t = tenantOf(ctx);
      return db.withTenant(t, async (tx) => {
        const g = await repo.context(tx, t, ctx.userId, SECURITY_RULES_VERSION, challengeId, false);
        const me = gate(g);
        const ch = g.challenge;
        if (ch?.status !== 'published' || ch.kind !== 'flags')
          throw new SecurityChallengeNotFoundError();
        if (!PUZZLES.some((p) => p.id === puzzleId)) throw new PuzzleNotFoundError();
        const now = clock();
        const ok = flagMatches(flagOf(secret, t, me, ch.key, puzzleId), guess);
        const rec = await repo.recordGuess(tx, t, {
          challengeId,
          membershipId: me,
          puzzleId,
          ok,
          limit: FLAG_WRONG_LIMIT,
          lockMinutes: FLAG_LOCK_MINUTES,
          now,
        });
        // no row back: the puzzle was solved already or is locked right now (nothing was counted)
        const state = rec ?? (await repo.guessState(tx, t, challengeId, me, puzzleId));
        const lockedUntil = lockedNow(state, now);
        if (state?.solvedAt) {
          return {
            puzzleId,
            status: ok && rec ? ('correct' as const) : ('already_solved' as const),
            guessesLeft: FLAG_WRONG_LIMIT,
            lockedUntil: null,
            message:
              ok && rec ? 'Correct. This puzzle is solved.' : 'You already solved this puzzle.',
          };
        }
        if (lockedUntil) {
          return {
            puzzleId,
            status: 'locked' as const,
            guessesLeft: 0,
            lockedUntil,
            message: rec
              ? `That was wrong guess number ${FLAG_WRONG_LIMIT}. This puzzle is locked for ${FLAG_LOCK_MINUTES} minutes. Use the time to re-read the file.`
              : `This puzzle is locked after ${FLAG_WRONG_LIMIT} wrong guesses. Try again in a few minutes.`,
          };
        }
        const wrong = state?.wrongCount ?? 0;
        const guessesLeft = FLAG_WRONG_LIMIT - wrong;
        return {
          puzzleId,
          status: 'wrong' as const,
          guessesLeft,
          lockedUntil: null,
          message: `That is not the flag. You have ${guessesLeft} guess${guessesLeft === 1 ? '' : 'es'} left before this puzzle locks.`,
        };
      });
    },

    async leaderboard(ctx: RequestContext, challengeId: string) {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) =>
        repo.leaderboard(
          tx,
          t,
          ctx.userId,
          SECURITY_RULES_VERSION,
          challengeId,
          SECURITY_LIMITS.boardRows,
          100 / SECURITY_LIMITS.puzzlesPerChallenge,
        ),
      );
      gate(g);
      if (!g.exists) throw new SecurityChallengeNotFoundError();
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
        items: items.filter((i) => i.rank <= SECURITY_LIMITS.boardRows),
        mine: mine ? { rank: mine.rank, score: mine.score } : null,
      };
    },

    // ------------------------------------------------------------------ staff
    async managedList(ctx: RequestContext): Promise<SecurityManagedList> {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        staffGate(await repo.member(tx, t, ctx.userId));
        const rows = await repo.managedList(tx, t);
        const have = new Set(rows.map((r) => r.key as string));
        return {
          items: rows.map(managedView),
          available: SECURITY_DEFINITIONS.filter((d) => !have.has(d.key)).map((d) => ({
            key: d.key,
            kind: d.kind,
            title: d.title,
          })),
        };
      });
    },

    async install(ctx: RequestContext, key: string): Promise<SecurityManagedChallenge> {
      const t = manager(ctx);
      const def = securityDefinitionOf(key);
      if (!def) throw new DefinitionNotFoundError();
      const id = newId();
      try {
        return await db.withTenant(t, async (tx) => {
          const me = staffGate(await repo.member(tx, t, ctx.userId));
          await repo.insertChallenge(tx, t, {
            id,
            key,
            kind: def.kind,
            title: def.title,
            brief: def.brief,
            createdBy: me,
            now: clock(),
          });
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.security_challenge_installed',
            targetType: 'ailab_security_challenge',
            targetId: id,
            metadata: { key },
          });
          return managedView((await repo.managedOne(tx, t, id)) as Row);
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw new SecurityChallengeExistsError();
        throw err;
      }
    },

    async patch(
      ctx: RequestContext,
      id: string,
      patch: { title?: string; brief?: string; attemptsCap?: number; status?: string },
    ): Promise<SecurityManagedChallenge> {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        staffGate(await repo.member(tx, t, ctx.userId));
        const cur = await repo.managedOne(tx, t, id);
        if (!cur) throw new SecurityChallengeNotFoundError();
        const next = {
          title: (patch.title ?? textOnly(cur.title)).trim(),
          brief: patch.brief ?? textOnly(cur.brief),
          attemptsCap: patch.attemptsCap ?? Number(cur.attemptsCap),
          status: patch.status ?? textOnly(cur.status),
        };
        await repo.updateChallenge(tx, t, id, { ...next, now: clock() });
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'ailab.security_challenge_changed',
          targetType: 'ailab_security_challenge',
          targetId: id,
          metadata: { fields: Object.keys(patch).sort(), status: next.status },
        });
        return managedView((await repo.managedOne(tx, t, id)) as Row);
      });
    },

    /**
     * A trainer checks ONE member's work: the expected values of that member's own paper, files or flags. The only place an expected value
     * leaves the server, so it is staff-only and AUDITED (ids only) in the same transaction.
     */
    async answerKey(ctx: RequestContext, challengeId: string, memberId: string) {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        staffGate(await repo.member(tx, t, ctx.userId));
        const k = await repo.keyContext(tx, t, challengeId, memberId);
        if (!k.key || !k.kind) throw new SecurityChallengeNotFoundError();
        if (k.memberName === null) throw new MemberNotFoundError();
        const def = securityDefinitionOf(k.key);
        if (!def) throw new SecurityChallengeNotFoundError();
        let questions: { id: string; text: string; expected: string }[] = [];
        if (k.kind === 'logs') {
          const expected = engine.answerKey(t, memberId, k.key);
          questions = engine
            .questions(t, memberId, k.key)
            .map((q) => ({ id: q.id, text: q.text, expected: expected[q.id] ?? '' }));
        } else if (k.kind === 'code_review') {
          const paper = paperOf(t, memberId, k.key);
          questions = paper.snippets.flatMap((s) => [
            {
              id: `${s.id}.lines`,
              text: `${s.title} (${s.language}): vulnerable lines`,
              expected: s.vulnerable.join(','),
            },
            { id: `${s.id}.class`, text: `${s.title}: class of flaw`, expected: s.cls },
            { id: `${s.id}.fix`, text: `${s.title}: the correct fix`, expected: s.correctOption },
          ]);
        } else if (k.kind === 'flags') {
          questions = PUZZLES.map((p) => ({
            id: p.id,
            text: p.title,
            expected: flagOf(secret, t, memberId, k.key as string, p.id),
          }));
        }
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'ailab.answer_key_viewed',
          targetType: 'ailab_security_challenge',
          targetId: challengeId,
          metadata: { challengeId, memberId },
        });
        return {
          member: { membershipId: memberId, name: k.memberName },
          definitionVersion: def.version,
          seedVersion: engine.seedVersion,
          questions,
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

  function managedView(r: Row): SecurityManagedChallenge {
    return {
      id: r.id as string,
      key: r.key as string,
      kind: r.kind as SecurityManagedChallenge['kind'],
      title: r.title as string,
      brief: r.brief as string,
      status: r.status as SecurityManagedChallenge['status'],
      attemptsCap: Number(r.attemptsCap),
      definitionVersion: securityDefinitionOf(r.key as string)?.version ?? 0,
      attempts: Number(r.attempts),
      updatedAt: iso(r.updatedAt),
    };
  }
}
export type SecurityService = ReturnType<typeof createSecurityService>;
