import { parseArgs } from 'node:util';
import { LabToolError, loadLabEnv, openLabTools, skipReason } from '../ailab-seed/lab-tools';
import { DEMO_ASKS, REFERENCE_PROMPTS } from '../ailab-seed/reference-prompts';
import { loadDotEnv } from '../config/env';
import { InstallGuardError } from '../program-package/guard';

// pnpm ailab:warm --slug <college>
// Fills the LLM cache with exactly what the demo script types: the good and the lazy reference prompt of each sample Prompt Arena challenge (every case
// of each run) and the two RAG Lab questions at the lab's default settings. Prints how many model calls it spent; a second run spends none (all cached).
// The sampling lab is NOT warmed: it is meant to give different answers.

async function main(): Promise<void> {
  loadDotEnv();
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: { slug: { type: 'string' } },
    strict: true,
  });
  if (!values.slug) throw new LabToolError('usage: pnpm ailab:warm --slug <college>');
  loadLabEnv();
  const why = skipReason(process.env);
  if (why) {
    console.log(`skipped: ${why}`);
    return;
  }
  const lab = await openLabTools(values.slug);
  try {
    const before = await lab.callsSoFar();
    const rows = (
      await lab.q(
        'SELECT id, title FROM lms.ailab_prompt_challenges WHERE tenant_id = $1 ORDER BY created_at, id',
        [lab.tenantId],
      )
    ).rows;
    let runs = 0;
    for (const c of rows) {
      const pair = REFERENCE_PROMPTS[c.title as string];
      if (!pair) continue;
      for (const text of [pair.good, pair.lazy]) {
        const r = await lab.runPrompt(c.id, text);
        runs += 1;
        console.log(`${String(c.title).padEnd(24)} ${r.status} ${r.passed}/${r.total}`);
      }
    }
    const corpus = (
      await lab.q(
        "SELECT id FROM lms.ailab_corpora WHERE tenant_id = $1 AND status = 'active' ORDER BY created_at LIMIT 1",
        [lab.tenantId],
      )
    ).rows[0];
    let asks = 0;
    if (corpus) {
      for (const a of DEMO_ASKS) {
        const r = await lab.ask(corpus.id, a.question);
        asks += 1;
        console.log(
          `RAG ask: "${a.question.slice(0, 50)}" ${r.cached ? 'already cached' : 'now cached'}`,
        );
      }
    }
    const after = await lab.callsSoFar();
    console.log(
      `\nwarmed ${runs} Prompt Arena runs and ${asks} RAG questions; model calls recorded: ${after.total - before.total} (cached answers record none)`,
    );
  } finally {
    await lab.close();
  }
}

main().catch((e) => {
  const known = e instanceof LabToolError || e instanceof InstallGuardError;
  console.error(known ? (e as Error).message : e);
  process.exit(1);
});
