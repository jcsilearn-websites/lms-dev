import type { SampleResult } from '../../../contracts';
import { can } from '../../../core/authz';
import type { RequestContext } from '../../../core/context';
import { ForbiddenError } from '../../../core/errors';
import { AilabBudgetExceededError } from '../../../core/llm';
import { type OpLog, silentLog, startOp } from '../../../core/oplog';
import type { AilabGateway } from '../ailab.gateway';

// The Sampling Lab: the same prompt several times at one temperature, so a learner sees the variance. NOT cached (variance is the point),
// and every call counts against the budget. The prompt is the person's text: the user turn only.
const SAMPLE_SYSTEM =
  'You are a helpful assistant in a classroom experiment. Answer the user in at most three sentences of plain text.';

export function createSampleService(deps: { gateway: AilabGateway; log?: OpLog }) {
  const { gateway } = deps;
  const log = deps.log ?? silentLog;
  return {
    async sample(
      ctx: RequestContext,
      body: { prompt: string; temperature: number; runs: number },
    ): Promise<SampleResult> {
      if (!ctx.tenantId || !can(ctx, 'ailab.use')) throw new ForbiddenError();
      const op = startOp(log, 'ailab.sample', { tenantId: ctx.tenantId, runs: body.runs });
      const runs: SampleResult['runs'] = [];
      try {
        for (let i = 0; i < body.runs; i++) {
          try {
            const r = await gateway.run(
              { tenantId: ctx.tenantId, userId: ctx.userId },
              {
                feature: 'sample',
                system: SAMPLE_SYSTEM,
                user: body.prompt.trim(),
                temperature: body.temperature,
                maxOutputTokens: 300,
                useCache: false,
                // the person's prompt is kept once (personal data), with the first answer
                ...(i === 0
                  ? { remember: { kind: 'sample' as const, prompt: body.prompt.trim() } }
                  : {}),
              },
            );
            runs.push({ text: r.text, inputTokens: r.inputTokens, outputTokens: r.outputTokens });
          } catch (err) {
            // the budget ran out part-way: what was made is still shown
            if (err instanceof AilabBudgetExceededError && runs.length > 0) break;
            throw err;
          }
        }
        op.finish({ calls: runs.length });
        return { runs, callsUsed: runs.length };
      } catch (err) {
        op.fail(err);
        throw err;
      }
    },
  };
}
export type SampleService = ReturnType<typeof createSampleService>;
