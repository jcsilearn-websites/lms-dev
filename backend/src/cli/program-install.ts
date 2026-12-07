import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { DefinitionError } from '../program-package/definition';
import { InstallGuardError } from '../program-package/guard';
import { InstallError, runInstall } from '../program-package/install';

// pnpm program:install --file <definition.json> --slug <college> [--term <term id>] [--dry-run]
//                      [--allow-production --confirm-production <college slug>]
// Installs a program definition (docs/irc-backend.md) into ONE named college over the owner connection. Refuses production and a database host
// that is not this machine (or PROGRAM_INSTALL_ALLOWED_HOSTS) unless BOTH --allow-production and --confirm-production <the slug> are given.
// Exit codes: 0 installed / already installed / dry run, 1 a refusal or an error.

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: {
      file: { type: 'string' },
      slug: { type: 'string' },
      term: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'allow-production': { type: 'boolean', default: false },
      'confirm-production': { type: 'string' },
    },
    strict: true,
  });
  if (!values.file || !values.slug)
    throw new InstallError(
      'usage: pnpm program:install --file <definition.json> --slug <college> [--term <id>] [--dry-run] [--allow-production --confirm-production <slug>]',
    );
  const definition: unknown = JSON.parse(await readFile(values.file, 'utf8'));
  const r = await runInstall({
    definition,
    slug: values.slug,
    termId: values.term,
    dryRun: values['dry-run'],
    allowProduction: values['allow-production'],
    confirmProduction: values['confirm-production'],
    log: (m) => console.log(m),
  });
  if (r.result === 'already_installed') {
    console.log(`already installed: program ${r.programId} (nothing changed)`);
    return;
  }
  console.log(
    `${r.result === 'dry_run' ? 'would install' : 'installed'}: ${r.courses} courses, ${r.offerings} offerings (draft), ${r.modules} modules, ${r.items} items, ${r.stages} stages, skills ${r.skills.created} new + ${r.skills.reused} reused${r.programId ? `; program ${r.programId} (draft: review it, then activate it)` : ''}`,
  );
}

main().catch((e) => {
  const known =
    e instanceof InstallError || e instanceof InstallGuardError || e instanceof DefinitionError;
  console.error(known ? (e as Error).message : e);
  process.exit(1);
});
