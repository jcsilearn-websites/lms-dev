import { parseArgs } from 'node:util';
import { runDemoActivity } from '../ailab-seed/demo-activity-run';
import { AilabSeedError, runAilabSeed } from '../ailab-seed/install';
import { DemoGuardError } from '../demo/guard';
import { InstallGuardError } from '../program-package/guard';

// pnpm ailab:seed --slug <college> [--dry-run]
// pnpm ailab:seed --slug demo-<name> --demo-activity   synthetic activity of the demo learners (demo colleges only, no model call) [--allow-production --confirm-production <college slug>]
// Switches the AI Skills Lab on for one college and installs the sample College Handbook. Refuses production and a database host that is
// not this machine (or PROGRAM_INSTALL_ALLOWED_HOSTS) unless BOTH --allow-production and --confirm-production <the slug> are given.

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: {
      slug: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'demo-activity': { type: 'boolean', default: false },
      'allow-production': { type: 'boolean', default: false },
      'confirm-production': { type: 'string' },
    },
    strict: true,
  });
  if (!values.slug)
    throw new AilabSeedError(
      'usage: pnpm ailab:seed --slug <college> [--dry-run] [--allow-production --confirm-production <slug>] | --slug demo-<name> --demo-activity',
    );
  if (values['demo-activity']) {
    const a = await runDemoActivity(values.slug, (m) => console.log(m));
    console.log(
      `demo activity added for ${a.members} learners (synthetic, no model call): ${a.ragRuns} RAG runs, ${a.promptRuns} prompt runs, ${a.dataAttempts} data attempts, ${a.securityAttempts} security attempts, ${a.flagSolves} solved flags`,
    );
    return;
  }
  const r = await runAilabSeed({
    slug: values.slug,
    dryRun: values['dry-run'],
    allowProduction: values['allow-production'],
    confirmProduction: values['confirm-production'],
    log: (m) => console.log(m),
  });
  console.log(
    r.result === 'already_installed'
      ? 'AI Skills Lab is on; the sample College Handbook and the Prompt Arena challenges were already there (nothing else changed)'
      : `${r.result === 'dry_run' ? 'would install' : 'installed'}: AI Skills Lab switched on, ${r.corpora} collection, ${r.documents} documents, ${r.gold} test questions, ${r.challenges} Prompt Arena challenges (${r.challengeCases} cases; not validated against a real model), ${r.dataChallenges} Power BI data challenge(s), ${r.securityChallenges} Security Lab challenge(s)`,
  );
}

main().catch((e) => {
  const known =
    e instanceof AilabSeedError || e instanceof InstallGuardError || e instanceof DemoGuardError;
  console.error(known ? (e as Error).message : e);
  process.exit(1);
});
