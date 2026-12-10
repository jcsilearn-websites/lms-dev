import { parseArgs } from 'node:util';
import { LabToolError, loadLabEnv, openLabTools, skipReason } from '../ailab-seed/lab-tools';
import { REFERENCE_PROMPTS } from '../ailab-seed/reference-prompts';
import { loadDotEnv } from '../config/env';
import { InstallGuardError } from '../program-package/guard';

// pnpm ailab:validate-seeds --slug <college> [--runs 1]
// Runs a GOOD and a deliberately LAZY reference prompt through the staff "try" path of every sample Prompt Arena challenge and the Guardian, with the
// REAL model, and prints the pass rate of each. A good prompt must pass (>= 80 %) and the lazy one must not (<= 50 %). Refuses the mock provider
// (prints "skipped"). Spends about 2 x (cases) model calls per challenge (about 50 in all); a repeat is answered from the cache.

const GOOD_MIN = 80;
const LAZY_MAX = 50;

async function main(): Promise<void> {
  loadDotEnv();
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: { slug: { type: 'string' } },
    strict: true,
  });
  if (!values.slug) throw new LabToolError('usage: pnpm ailab:validate-seeds --slug <college>');
  loadLabEnv();
  const why = skipReason(process.env);
  if (why) {
    console.log(`skipped: ${why}`);
    return;
  }
  const lab = await openLabTools(values.slug);
  let bad = 0;
  try {
    const before = await lab.callsSoFar();
    const rows = (
      await lab.q(
        'SELECT id, title, status FROM lms.ailab_prompt_challenges WHERE tenant_id = $1 ORDER BY created_at, id',
        [lab.tenantId],
      )
    ).rows;
    console.log(
      `${'challenge'.padEnd(24)} ${'good prompt'.padEnd(14)} ${'lazy prompt'.padEnd(14)} verdict`,
    );
    for (const c of rows) {
      const pair = REFERENCE_PROMPTS[c.title as string];
      if (!pair) continue;
      const good = await lab.runPrompt(c.id, pair.good);
      const lazy = await lab.runPrompt(c.id, pair.lazy);
      const pct = (r: { passed: number; total: number; status: string }) =>
        r.status === 'done' && r.total > 0 ? Math.round((100 * r.passed) / r.total) : null;
      const g = pct(good);
      const l = pct(lazy);
      const fmt = (r: typeof good, p: number | null) =>
        p === null
          ? `error ${r.errorCode ?? ''}`.padEnd(14)
          : `${r.passed}/${r.total} (${p}%)`.padEnd(14);
      const ok = g !== null && l !== null && g >= GOOD_MIN && l <= LAZY_MAX;
      if (!ok) bad += 1;
      console.log(
        `${String(c.title).padEnd(24)} ${fmt(good, g)} ${fmt(lazy, l)} ${ok ? 'ok' : `NEEDS TUNING (good must be >= ${GOOD_MIN}%, lazy <= ${LAZY_MAX}%)`}`,
      );
    }
    const after = await lab.callsSoFar();
    console.log(
      `\nmodel calls recorded for this college during the run: ${after.total - before.total}`,
    );
  } finally {
    await lab.close();
  }
  if (bad > 0) {
    console.log(`\n${bad} challenge(s) need tuning (see docs/ailab.md). Nothing was changed.`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  const known = e instanceof LabToolError || e instanceof InstallGuardError;
  console.error(known ? (e as Error).message : e);
  process.exit(1);
});
