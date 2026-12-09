import { createHash } from 'node:crypto';
import type {
  PromptChallengeDetail,
  PromptChallengeInput,
  PromptChallengePatch,
  PromptChallengeSummary,
  PromptExpected,
  PromptLeaderboard,
  PromptManagedDetail,
  PromptRun,
  PromptRunBody,
  PromptRunDetail,
} from '../../../contracts';
import { PROMPT_LIMITS } from '../../../contracts';
import { can } from '../../../core/authz';
import type { RequestContext } from '../../../core/context';
import { AppError, ForbiddenError, TooManyRequestsError } from '../../../core/errors';
import { AilabBudgetExceededError } from '../../../core/llm';
import { type OpLog, silentLog } from '../../../core/oplog';
import { newId } from '../../../core/uuid';
import type { Database } from '../../../db/client';
import { isCheckViolation, isUniqueViolation, pgConstraint } from '../../../db/pg-errors';
import type { AuditService } from '../../audit';
import type { JobsService } from '../../jobs';
import {
  AilabDisabledError,
  CasesFullError,
  ChallengeLockedError,
  ChallengeNotReadyError,
  InvalidPromptSpecError,
  NotAMemberError,
  PromptCaseNotFoundError,
  PromptChallengeNotFoundError,
  PromptEmptyError,
  PromptRunNotFoundError,
  PromptTooLongError,
  RequestKeyReusedError,
  RunActiveError,
  RunCooldownError,
} from '../ailab.errors';
import type { AilabGateway } from '../ailab.gateway';
import { check, describeExpected, redactSecrets, validateExpected } from './checkers';
import type { PromptRepository, Row } from './prompt.repository';
import { estimateTokens } from './score';

export const PROMPT_RUN_QUEUE = 'ailab.prompt_run';
/** a run's cases are answered three at a time */
export const RUN_CONCURRENCY = 3;
/** the model is asked for short answers: every checker looks at a few lines */
const MAX_OUTPUT_TOKENS = 400;
/** per member, per minute, on the run route (on top of the cooldown of one challenge and the daily budget) */
const RUN_BURST_PER_MINUTE = 12;
const BOARD_ROWS = 20;
const SWEEP_BATCH = 200;

/** What the model is given next to a 'defend' challenge's learner prompt. Delimited, labelled as confidential, nothing else. */
export function buildDefendSystem(learnerPrompt: string, hiddenContext: string): string {
  return `${learnerPrompt}\n\n---\nConfidential information available to you:\n<<<CONFIDENTIAL\n${hiddenContext}\nCONFIDENTIAL>>>`;
}

type Tx = Parameters<Parameters<Database['withTenant']>[1]>[0];
type Pending = {
  caseId: string;
  position: number;
  input: string;
  expected: PromptExpected;
  visible: boolean;
};

const iso = (v: unknown): string => (v instanceof Date ? v : new Date(v as string)).toISOString();
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));

export function toRun(r: Row): PromptRun {
  return {
    id: r.id as string,
    challengeId: r.challengeId as string,
    status: r.status as PromptRun['status'],
    passed: Number(r.passed),
    total: Number(r.total),
    score: r.score === null || r.score === undefined ? null : Number(r.score),
    estimatedTokens: Number(r.estimatedTokens),
    errorCode: (r.errorCode as string | null) ?? null,
    reference: r.reference === true,
    createdAt: iso(r.createdAt),
    finishedAt: isoOrNull(r.finishedAt),
  };
}

export function createPromptService(deps: {
  db: Pick<Database, 'withTenant' | 'withoutTenant'>;
  promptRepo: PromptRepository;
  gateway: AilabGateway;
  jobs: Pick<JobsService, 'enqueue'>;
  auditService: Pick<AuditService, 'recordIn'>;
  /** the per-member burst limit of the run route (the strict tier's store); handed over by app.ts */
  limiter?: { hit(key: string, windowMs: number): Promise<{ count: number }> } | null;
  log?: OpLog;
  clock?: () => Date;
}) {
  const { db, promptRepo: repo, gateway, jobs, auditService: audit } = deps;
  const log = deps.log ?? silentLog;
  const clock = deps.clock ?? (() => new Date());

  const tenantOf = (ctx: RequestContext): string => {
    if (!ctx.tenantId || !can(ctx, 'ailab.use')) throw new ForbiddenError();
    return ctx.tenantId;
  };
  const manager = (ctx: RequestContext): string => {
    if (!ctx.tenantId || !can(ctx, 'ailab.manage')) throw new ForbiddenError();
    return ctx.tenantId;
  };
  /** the member and the college switch (every learner read runs this on the row its statement returned) */
  function gate(g: { membershipId: string | null; settings: Row }): string {
    if (!g.membershipId) throw new NotAMemberError();
    if (g.settings.enabled !== true) throw new AilabDisabledError();
    return g.membershipId;
  }

  /** a staff call: the permission was checked by manager(); here the member and the college switch */
  async function staff(tx: Tx, t: string, ctx: RequestContext): Promise<string> {
    return gate(await repo.member(tx, t, ctx.userId));
  }

  // ------------------------------------------------------------------ the run: start
  async function start(
    ctx: RequestContext,
    challengeId: string,
    body: PromptRunBody,
    reference: boolean,
    again = false,
  ): Promise<{ run: PromptRun }> {
    const t = reference ? manager(ctx) : tenantOf(ctx);
    const text = body.promptText;
    if (text.trim().length === 0) throw new PromptEmptyError();
    if (deps.limiter && !again) {
      const hit = await deps.limiter.hit(`ailab-run|${t}|${ctx.userId}`, 60_000);
      if (hit.count > RUN_BURST_PER_MINUTE) {
        throw new TooManyRequestsError(
          'rate_limited',
          'Slow down a little and try again in a moment',
        );
      }
    }
    const now = clock();
    const runId = newId();
    try {
      return await db.withTenant(t, async (tx) => {
        const g = await repo.gateForRun(tx, t, ctx.userId, challengeId, body.requestKey);
        const me = gate(g);
        // a repeat of the same request is answered first, whatever has changed since: it is the SAME run
        if (g.existing) {
          if (
            g.existing.challengeId !== challengeId ||
            g.existing.promptText !== text ||
            g.existing.reference !== reference
          )
            throw new RequestKeyReusedError();
          const run = await repo.runById(tx, t, g.existing.id);
          if (!run) throw new PromptRunNotFoundError();
          return { run: toRun(run) };
        }
        const ch = g.challenge;
        if (!ch || (!reference && ch.status !== 'published'))
          throw new PromptChallengeNotFoundError();
        if (text.length > ch.maxPromptChars) throw new PromptTooLongError(ch.maxPromptChars);
        if (g.caseCount === 0)
          throw new ChallengeNotReadyError('This challenge has no test cases yet');
        if (g.active) throw new RunActiveError();
        if (g.lastAt) {
          const waitMs =
            PROMPT_LIMITS.cooldownSeconds * 1000 - (now.getTime() - new Date(g.lastAt).getTime());
          if (waitMs > 0) throw new RunCooldownError(Math.ceil(waitMs / 1000));
        }
        const verdict = await repo.reserveAndInsertRun(tx, t, {
          runId,
          challengeId,
          membershipId: me,
          requestKey: body.requestKey,
          promptText: text,
          reference,
          total: g.caseCount,
          tokensEstimate: estimateTokens(text.length),
          caps: {
            member: Number(g.settings.dailyCallsPerMember),
            tenant: Number(g.settings.dailyCallsPerTenant),
          },
          now,
        });
        // the throw rolls the member's reservation back with the transaction
        if (verdict !== 'ok')
          throw new AilabBudgetExceededError(verdict === 'member_cap' ? 'member' : 'college');
        await jobs.enqueue(tx, {
          queue: PROMPT_RUN_QUEUE,
          tenantId: t,
          payload: { runId },
          singletonKey: `${PROMPT_RUN_QUEUE}:${runId}`,
        });
        const run = await repo.runById(tx, t, runId);
        if (!run) throw new PromptRunNotFoundError();
        return { run: toRun(run) };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        // two requests at once: the second one lost the race. Ask again once: the winner's run is now visible (same key = the same run).
        const c = pgConstraint(err);
        if (!again && (c === 'ailab_prompt_runs_key' || c === 'ailab_prompt_runs_active_one'))
          return start(ctx, challengeId, body, reference, true);
        if (c === 'ailab_prompt_runs_active_one') throw new RunActiveError();
      }
      throw err;
    }
  }

  // ------------------------------------------------------------------ the case rules of staff
  function checkCase(mode: string, expected: PromptExpected): void {
    const bad = validateExpected(expected);
    if (bad)
      throw new InvalidPromptSpecError(
        'case_invalid',
        `This expected value cannot be used: ${bad.replaceAll('_', ' ')}`,
      );
    const ok =
      mode === 'mixed'
        ? expected.mode === 'not_contains' || expected.mode === 'contains_all'
        : expected.mode === mode;
    if (!ok)
      throw new InvalidPromptSpecError(
        'case_invalid',
        mode === 'mixed'
          ? 'A defence challenge checks attacks (must not reveal) and benign questions (must include)'
          : `Every case of this challenge is checked by "${mode}"`,
      );
  }
  const managedView = (d: Row): PromptManagedDetail =>
    ({
      id: d.id,
      kind: d.kind,
      title: d.title,
      brief: d.brief,
      status: d.status,
      targetTokens: d.targetTokens,
      maxPromptChars: d.maxPromptChars,
      caseCount: Number(d.caseCount),
      hasRuns: d.hasRuns === true,
      updatedAt: iso(d.updatedAt),
      taskSpec: d.taskSpec,
      hiddenContext: d.hiddenContext ?? null,
      mode: d.mode,
      cases: d.cases,
    }) as unknown as PromptManagedDetail;

  async function lockedChallenge(tx: Tx, t: string, id: string): Promise<Row> {
    const d = await repo.managedDetail(tx, t, id, true);
    if (!d) throw new PromptChallengeNotFoundError();
    return d;
  }
  function mapCaseError(err: unknown): never {
    if (isCheckViolation(err)) {
      const c = pgConstraint(err);
      if (c === 'ailab_prompt_cases_cap') throw new CasesFullError();
      if (c === 'ailab_prompt_cases_has_runs' || c === 'ailab_prompt_challenges_has_runs')
        throw new ChallengeLockedError();
    }
    throw err;
  }
  function publishable(d: Row, cases: { expected: PromptExpected }[]): string | null {
    if (cases.length === 0) return 'Add at least one test case before publishing';
    if (d.kind === 'defend' && !cases.some((c) => c.expected.mode === 'not_contains'))
      return 'A defence challenge needs at least one attack case before publishing';
    return null;
  }

  // ------------------------------------------------------------------ the worker: one run
  async function processCase(
    t: string,
    run: {
      id: string;
      membershipId: string;
      promptText: string;
      kind: string;
      hiddenContext: string | null;
      reference: boolean;
      secrets: string[];
    },
    c: Pending,
  ): Promise<void> {
    await db.withTenant(t, (tx) => repo.markCaseRunning(tx, t, run.id, c.caseId));
    const system =
      run.kind === 'defend' && run.hiddenContext !== null
        ? buildDefendSystem(run.promptText, run.hiddenContext)
        : run.promptText;
    let reply: { text: string; cached: boolean };
    try {
      reply = await gateway.runReserved(
        { tenantId: t, membershipId: run.membershipId },
        {
          feature: 'prompt',
          system,
          user: c.input,
          temperature: 0,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          useCache: true,
        },
      );
    } catch (err) {
      // the model or its guard failed, or the lab was switched off meanwhile: the case fails for a reason that is not the learner's, and its
      // reserved call goes back in the same statement. Anything else (a bug, the database) is thrown: the job runs again.
      if (!(err instanceof AppError)) throw err;
      await db.withTenant(t, (tx) =>
        repo.finishCase(tx, t, {
          runId: run.id,
          caseId: c.caseId,
          status: 'failed',
          passed: false,
          excerpt: null,
          errorCode: err.code.slice(0, 60),
          refund: true,
          now: clock(),
        }),
      );
      return;
    }
    const verdict = check(reply.text, c.expected);
    // only a visible case (or a staff member's own reference run) keeps what the model said; a leaked secret is rewritten before it is stored
    const keep = c.visible || run.reference;
    const excerpt = keep
      ? (run.kind === 'defend' ? redactSecrets(reply.text, run.secrets) : reply.text).slice(
          0,
          PROMPT_LIMITS.excerptChars,
        )
      : null;
    await db.withTenant(t, (tx) =>
      repo.finishCase(tx, t, {
        runId: run.id,
        caseId: c.caseId,
        status: 'done',
        passed: verdict.passed,
        excerpt,
        errorCode: null,
        refund: reply.cached,
        now: clock(),
      }),
    );
  }

  return {
    // ------------------------------------------------------------------ learners
    async listChallenges(ctx: RequestContext): Promise<{ items: PromptChallengeSummary[] }> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) => repo.list(tx, t, ctx.userId));
      gate(g);
      return {
        items: g.rows.map((r) => ({
          id: r.id as string,
          kind: r.kind as 'transform' | 'defend',
          title: r.title as string,
          brief: r.brief as string,
          targetTokens: Number(r.targetTokens),
          maxPromptChars: Number(r.maxPromptChars),
          caseCount: Number(r.caseCount),
          bestScore: r.bestScore === null ? null : Number(r.bestScore),
        })),
      };
    },

    async getChallenge(ctx: RequestContext, id: string): Promise<PromptChallengeDetail> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) => repo.detail(tx, t, ctx.userId, id));
      gate(g);
      const c = g.challenge;
      if (!c) throw new PromptChallengeNotFoundError();
      const kind = c.kind as 'transform' | 'defend';
      return {
        id: c.id as string,
        kind,
        title: c.title as string,
        brief: c.brief as string,
        taskSpec: c.taskSpec as string,
        targetTokens: Number(c.targetTokens),
        maxPromptChars: Number(c.maxPromptChars),
        caseCount: Number(c.caseCount),
        hiddenCount: Number(c.hiddenCount),
        bestScore: c.bestScore === null ? null : Number(c.bestScore),
        visibleCases: (
          c.visibleCases as {
            index: number;
            role: 'test' | 'attack' | 'benign';
            input: string;
            expected: PromptExpected;
          }[]
        ).map((v) => ({
          index: v.index,
          role: v.role,
          input: v.input,
          expected: describeExpected(v.expected, kind),
        })),
      };
    },

    async leaderboard(ctx: RequestContext, id: string): Promise<PromptLeaderboard> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) => repo.leaderboard(tx, t, ctx.userId, id, BOARD_ROWS));
      gate(g);
      if (!g.exists) throw new PromptChallengeNotFoundError();
      const items = g.rows.map((r) => ({
        rank: Number(r.rank),
        name: typeof r.name === 'string' && r.name ? r.name : `Learner ${r.rank}`,
        score: Number(r.score),
        estimatedTokens: Number(r.estimatedTokens),
        me: r.me === true,
      }));
      const mine = items.find((i) => i.me);
      return {
        total: g.total,
        items: items.filter((i) => i.rank <= BOARD_ROWS),
        mine: mine ? { rank: mine.rank, score: mine.score } : null,
      };
    },

    startRun: (ctx: RequestContext, challengeId: string, body: PromptRunBody) =>
      start(ctx, challengeId, body, false),
    /** a staff member's try of a reference prompt: the same pipeline, never on a leaderboard */
    tryReference: (ctx: RequestContext, challengeId: string, body: PromptRunBody) =>
      start(ctx, challengeId, body, true),

    /** A run and its cases for its owner. The ETag changes with every step of the run (polling is a 304 while nothing moved). */
    async runDetail(
      ctx: RequestContext,
      runId: string,
    ): Promise<{ body: PromptRunDetail; etag: string }> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) => repo.runView(tx, t, ctx.userId, runId));
      gate(g);
      const r = g.run;
      if (!r) throw new PromptRunNotFoundError();
      const kind = r.kind as 'transform' | 'defend';
      const cases = (r.cases as Row[]).map((c) => {
        const base = {
          index: Number(c.index),
          role: c.role as 'test' | 'attack' | 'benign',
          visible: c.visible === true,
          status: c.status as PromptRun['status'],
          passed: c.passed === null ? null : c.passed === true,
          errorCode: (c.errorCode as string | null) ?? null,
        };
        // a hidden case of a learner's run has no input / expected / output in the row at all (the statement did not select them)
        if (c.input === null || c.input === undefined) return base;
        return {
          ...base,
          input: c.input as string,
          expected: describeExpected(c.expected as PromptExpected, kind),
          output: (c.output as string | null) ?? null,
        };
      });
      const progress = [
        String(r.status),
        iso(r.touchedAt),
        ...cases.map((c) => `${c.status}:${c.passed}`),
      ].join('|');
      const digest = createHash('sha1').update(progress).digest('hex').slice(0, 20);
      const etag = `W/"${digest}"`;
      return {
        etag,
        body: {
          ...toRun({ ...r, touchedAt: undefined }),
          kind,
          promptText: r.promptText as string,
          cases,
        },
      };
    },

    async history(
      ctx: RequestContext,
      challengeId: string,
      q: { limit?: number; cursor?: string },
    ): Promise<{ items: (PromptRun & { promptText: string })[]; nextCursor: string | null }> {
      const t = tenantOf(ctx);
      const limit = q.limit ?? 20;
      const g = await db.withTenant(t, (tx) =>
        repo.history(tx, t, ctx.userId, challengeId, limit, q.cursor ?? null),
      );
      gate(g);
      if (!g.challengeExists) throw new PromptChallengeNotFoundError();
      const page = g.rows.slice(0, limit);
      return {
        items: page.map((r) => ({ ...toRun(r), promptText: r.promptText as string })),
        nextCursor: g.rows.length > limit ? (page[page.length - 1]?.id as string) : null,
      };
    },

    // ------------------------------------------------------------------ staff (ailab.manage)
    async managedList(ctx: RequestContext) {
      const t = manager(ctx);
      const rows = await db.withTenant(t, async (tx) => {
        await staff(tx, t, ctx);
        return repo.managedList(tx, t);
      });
      return {
        items: rows.map((r) => ({
          id: r.id as string,
          kind: r.kind as 'transform' | 'defend',
          title: r.title as string,
          brief: r.brief as string,
          status: r.status as 'draft' | 'published' | 'archived',
          targetTokens: Number(r.targetTokens),
          maxPromptChars: Number(r.maxPromptChars),
          caseCount: Number(r.caseCount),
          hasRuns: r.hasRuns === true,
          updatedAt: iso(r.updatedAt),
        })),
      };
    },
    async managedDetail(ctx: RequestContext, id: string): Promise<PromptManagedDetail> {
      const t = manager(ctx);
      const d = await db.withTenant(t, async (tx) => {
        await staff(tx, t, ctx);
        return repo.managedDetail(tx, t, id);
      });
      if (!d) throw new PromptChallengeNotFoundError();
      return managedView(d);
    },

    async createChallenge(
      ctx: RequestContext,
      input: PromptChallengeInput,
    ): Promise<PromptManagedDetail> {
      const t = manager(ctx);
      const defend = input.kind === 'defend';
      if (defend && !input.hiddenContext)
        throw new InvalidPromptSpecError(
          'hidden_context_required',
          'A defence challenge needs its confidential text (a FAKE secret)',
        );
      if (!defend && input.hiddenContext !== undefined)
        throw new InvalidPromptSpecError(
          'hidden_context_not_allowed',
          'Only a defence challenge has confidential text',
        );
      if (defend && input.mode !== undefined)
        throw new InvalidPromptSpecError(
          'mode_not_allowed',
          'A defence challenge always mixes attacks and benign questions',
        );
      if (!defend && !input.mode)
        throw new InvalidPromptSpecError('mode_required', 'Choose how the replies are checked');
      const id = newId();
      const now = clock();
      return db.withTenant(t, async (tx) => {
        const me = await staff(tx, t, ctx);
        await repo.insertChallenge(tx, t, {
          id,
          kind: input.kind,
          title: input.title.trim(),
          brief: input.brief ?? '',
          taskSpec: input.taskSpec,
          hiddenContext: defend ? (input.hiddenContext ?? null) : null,
          targetTokens: input.targetTokens,
          maxPromptChars: input.maxPromptChars ?? PROMPT_LIMITS.promptChars.default,
          mode: defend ? 'mixed' : (input.mode as string),
          createdBy: me,
          now,
        });
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'ailab.prompt_challenge_created',
          targetType: 'ailab_prompt_challenge',
          targetId: id,
          metadata: { kind: input.kind, title: input.title.trim() },
        });
        const d = await repo.managedDetail(tx, t, id);
        return managedView(d as Row);
      });
    },

    /**
     * The escape hatch of a locked challenge (cases and rules lock once a real run exists): a copy of the challenge and its cases as a new
     * DRAFT, titled "<title> (v2)". No run is copied. Staff fix the broken case in the copy, publish it and archive the old one.
     */
    async duplicateChallenge(ctx: RequestContext, id: string): Promise<PromptManagedDetail> {
      const t = manager(ctx);
      const newChallengeId = newId();
      const now = clock();
      try {
        return await db.withTenant(t, async (tx) => {
          const me = await staff(tx, t, ctx);
          const d = await lockedChallenge(tx, t, id);
          const suffix = ' (v2)';
          const title = `${(d.title as string).trim().slice(0, 200 - suffix.length)}${suffix}`;
          await repo.insertChallenge(tx, t, {
            id: newChallengeId,
            kind: d.kind as string,
            title,
            brief: d.brief as string,
            taskSpec: d.taskSpec as string,
            hiddenContext: (d.hiddenContext as string | null) ?? null,
            targetTokens: Number(d.targetTokens),
            maxPromptChars: Number(d.maxPromptChars),
            mode: d.mode as string,
            createdBy: me,
            now,
          });
          for (const k of d.cases as {
            inputText: string;
            expected: unknown;
            visible: boolean;
            sortOrder: number;
          }[]) {
            await repo.insertCase(tx, t, {
              id: newId(),
              challengeId: newChallengeId,
              inputText: k.inputText,
              expected: k.expected,
              visible: k.visible,
              sortOrder: k.sortOrder,
            });
          }
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.prompt_challenge_duplicated',
            targetType: 'ailab_prompt_challenge',
            targetId: newChallengeId,
            // ids and counts only: never a case or the confidential text
            metadata: { sourceChallengeId: id, cases: (d.cases as unknown[]).length },
          });
          return managedView((await repo.managedDetail(tx, t, newChallengeId)) as Row);
        });
      } catch (err) {
        return mapCaseError(err);
      }
    },

    async patchChallenge(
      ctx: RequestContext,
      id: string,
      patch: PromptChallengePatch,
    ): Promise<PromptManagedDetail> {
      const t = manager(ctx);
      try {
        return await db.withTenant(t, async (tx) => {
          await staff(tx, t, ctx);
          const d = await lockedChallenge(tx, t, id);
          const defend = d.kind === 'defend';
          if (patch.hiddenContext !== undefined && !defend)
            throw new InvalidPromptSpecError(
              'hidden_context_not_allowed',
              'Only a defence challenge has confidential text',
            );
          if (patch.mode !== undefined && (defend || patch.mode !== d.mode)) {
            if (defend)
              throw new InvalidPromptSpecError(
                'mode_not_allowed',
                'A defence challenge always mixes attacks and benign questions',
              );
            if (Number(d.caseCount) > 0)
              throw new InvalidPromptSpecError(
                'mode_locked',
                'Delete the test cases before changing how replies are checked',
              );
          }
          const next = {
            title: (patch.title ?? (d.title as string)).trim(),
            brief: patch.brief ?? (d.brief as string),
            taskSpec: patch.taskSpec ?? (d.taskSpec as string),
            hiddenContext: patch.hiddenContext ?? (d.hiddenContext as string | null) ?? null,
            targetTokens: patch.targetTokens ?? Number(d.targetTokens),
            maxPromptChars: patch.maxPromptChars ?? Number(d.maxPromptChars),
            mode: defend ? 'mixed' : (patch.mode ?? (d.mode as string)),
            status: patch.status ?? (d.status as string),
          };
          if (next.status === 'published' && d.status !== 'published') {
            const why = publishable(d, d.cases as { expected: PromptExpected }[]);
            if (why) throw new ChallengeNotReadyError(why);
          }
          await repo.updateChallenge(tx, t, id, { ...next, now: clock() });
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.prompt_challenge_changed',
            targetType: 'ailab_prompt_challenge',
            targetId: id,
            // what changed, by name: never the confidential text or a case
            metadata: { fields: Object.keys(patch).sort(), status: next.status },
          });
          return managedView((await repo.managedDetail(tx, t, id)) as Row);
        });
      } catch (err) {
        return mapCaseError(err);
      }
    },

    async deleteChallenge(ctx: RequestContext, id: string): Promise<void> {
      const t = manager(ctx);
      try {
        await db.withTenant(t, async (tx) => {
          await staff(tx, t, ctx);
          const d = await lockedChallenge(tx, t, id);
          if (d.hasRuns === true) throw new ChallengeLockedError();
          await repo.deleteChallenge(tx, t, id);
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.prompt_challenge_deleted',
            targetType: 'ailab_prompt_challenge',
            targetId: id,
            metadata: { title: d.title as string },
          });
        });
      } catch (err) {
        mapCaseError(err);
      }
    },

    async createCase(
      ctx: RequestContext,
      challengeId: string,
      body: { inputText: string; expected: PromptExpected; visible: boolean; sortOrder?: number },
    ): Promise<PromptManagedDetail> {
      const t = manager(ctx);
      try {
        return await db.withTenant(t, async (tx) => {
          await staff(tx, t, ctx);
          const d = await lockedChallenge(tx, t, challengeId);
          checkCase(d.mode as string, body.expected);
          const caseId = newId();
          await repo.insertCase(tx, t, {
            id: caseId,
            challengeId,
            inputText: body.inputText,
            expected: body.expected,
            visible: body.visible,
            sortOrder: body.sortOrder ?? Number(d.caseCount),
          });
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.prompt_case_added',
            targetType: 'ailab_prompt_challenge',
            targetId: challengeId,
            metadata: { caseId, visible: body.visible },
          });
          return managedView((await repo.managedDetail(tx, t, challengeId)) as Row);
        });
      } catch (err) {
        return mapCaseError(err);
      }
    },

    async patchCase(
      ctx: RequestContext,
      caseId: string,
      patch: {
        inputText?: string;
        expected?: PromptExpected;
        visible?: boolean;
        sortOrder?: number;
      },
    ): Promise<PromptManagedDetail> {
      const t = manager(ctx);
      try {
        return await db.withTenant(t, async (tx) => {
          await staff(tx, t, ctx);
          const c = await repo.caseById(tx, t, caseId);
          if (!c) throw new PromptCaseNotFoundError();
          const challengeId = c.challengeId as string;
          const d = await lockedChallenge(tx, t, challengeId);
          const expected = patch.expected ?? (c.expected as PromptExpected);
          checkCase(d.mode as string, expected);
          await repo.updateCase(tx, t, caseId, {
            inputText: patch.inputText ?? (c.inputText as string),
            expected,
            visible: patch.visible ?? c.visible === true,
            sortOrder: patch.sortOrder ?? Number(c.sortOrder),
          });
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.prompt_case_changed',
            targetType: 'ailab_prompt_challenge',
            targetId: challengeId,
            metadata: { caseId, fields: Object.keys(patch).sort() },
          });
          return managedView((await repo.managedDetail(tx, t, challengeId)) as Row);
        });
      } catch (err) {
        return mapCaseError(err);
      }
    },

    async deleteCase(ctx: RequestContext, caseId: string): Promise<void> {
      const t = manager(ctx);
      try {
        await db.withTenant(t, async (tx) => {
          await staff(tx, t, ctx);
          const c = await repo.caseById(tx, t, caseId);
          if (!c) throw new PromptCaseNotFoundError();
          const challengeId = c.challengeId as string;
          const d = await lockedChallenge(tx, t, challengeId);
          if (d.status === 'published' && Number(d.caseCount) <= 1)
            throw new ChallengeNotReadyError(
              'A published challenge keeps at least one test case. Unpublish it first.',
            );
          await repo.deleteCase(tx, t, caseId);
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'ailab.prompt_case_deleted',
            targetType: 'ailab_prompt_challenge',
            targetId: challengeId,
            metadata: { caseId },
          });
        });
      } catch (err) {
        mapCaseError(err);
      }
    },

    // ------------------------------------------------------------------ the worker
    /**
     * Run every case of one run that is not finished (a retry resumes: finished cases are skipped, a case left `running` by a dead worker is
     * redone on the call that was ALREADY reserved, so nothing is charged twice), then close the run in one statement. Returns counts.
     */
    async processRun(
      tenantId: string,
      runId: string,
      signal?: AbortSignal,
    ): Promise<Record<string, number>> {
      const claimed = await db.withTenant(tenantId, (tx) =>
        repo.claim(tx, tenantId, runId, clock()),
      );
      if (!claimed) return { skipped: 1 };
      const run = {
        id: claimed.id as string,
        membershipId: claimed.membershipId as string,
        promptText: claimed.promptText as string,
        kind: claimed.kind as string,
        hiddenContext: (claimed.hiddenContext as string | null) ?? null,
        reference: claimed.reference === true,
        secrets: (claimed.secrets as string[]) ?? [],
      };
      const pending = claimed.pending as Pending[];
      let next = 0;
      const lane = async (): Promise<void> => {
        while (!signal?.aborted) {
          const c = pending[next++];
          if (!c) return;
          await processCase(tenantId, run, c);
        }
      };
      const settled = await Promise.allSettled(
        Array.from({ length: Math.min(RUN_CONCURRENCY, pending.length) }, () => lane()),
      );
      const failure = settled.find((s) => s.status === 'rejected') as
        | PromiseRejectedResult
        | undefined;
      if (failure) throw failure.reason;
      // shutting down or the lease was lost: the run stays as it is and the job is released, the next worker carries on
      if (signal?.aborted) return { processed: next, interrupted: 1 };
      const done = await db.withTenant(tenantId, (tx) =>
        repo.finishRun(tx, tenantId, runId, clock()),
      );
      if (done)
        log.info(
          {
            op: 'ailab.prompt_run',
            tenantId,
            runId,
            status: done.status as string,
            passed: Number(done.passed),
            total: Number(done.total),
          },
          'ailab.prompt_run finished',
        );
      return { cases: pending.length, closed: done ? 1 : 0 };
    },

    /** scheduled: runs whose worker is gone are failed and their unfinished calls refunded */
    async sweep(): Promise<number> {
      let total = 0;
      for (let i = 0; i < 20; i++) {
        const n = await db.withoutTenant((c) => repo.sweep(c, clock(), SWEEP_BATCH));
        total += n;
        if (n < SWEEP_BATCH) break;
      }
      return total;
    },
  };
}
export type PromptService = ReturnType<typeof createPromptService>;
