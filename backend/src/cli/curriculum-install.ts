import { parseArgs } from 'node:util';
import { CurriculumInstallError, installCurriculum } from '../curriculum/install';
import { DefinitionError } from '../program-package/definition';
import { InstallGuardError } from '../program-package/guard';
import { InstallError } from '../program-package/install';

// pnpm curriculum:pro:install --slug <college> [--as <administrator email>] [--term <term id>] [--dry-run] [--demo-activity]
//                             [--allow-production --confirm-production <college slug>]
// Installs the professional track into ONE college and fills it (lessons, question banks, quizzes, exams, assignments,
// rubrics, starter files). Safe to run again: only content that changed is written. Same target guard as program:install.

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: {
      slug: { type: 'string' },
      as: { type: 'string' },
      term: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'demo-activity': { type: 'boolean', default: false },
      'allow-production': { type: 'boolean', default: false },
      'confirm-production': { type: 'string' },
    },
    strict: true,
  });
  if (!values.slug)
    throw new CurriculumInstallError(
      'usage: pnpm curriculum:pro:install --slug <college> [--as <email>] [--term <id>] [--dry-run] [--allow-production --confirm-production <slug>]',
    );
  const r = await installCurriculum({
    slug: values.slug,
    as: values.as,
    termId: values.term,
    dryRun: values['dry-run'],
    demoActivity: values['demo-activity'],
    allowProduction: values['allow-production'],
    confirmProduction: values['confirm-production'],
    log: (m) => console.log(m),
  });
  const part = (name: string, x: { total: number; written: number }) =>
    `  ${name}: ${x.total}${r.result === 'dry_run' ? '' : ` (${x.written} written)`}`;
  console.log(
    [
      `${r.result}: ${r.courses} courses`,
      part('lessons', r.lessons),
      part('questions', r.questions),
      part('quizzes and exams', r.assessments),
      part('assignments', r.assignments),
      part('starter files', r.files),
    ].join('\n'),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    const known =
      e instanceof CurriculumInstallError ||
      e instanceof InstallError ||
      e instanceof InstallGuardError ||
      e instanceof DefinitionError;
    console.error(known ? (e as Error).message : e);
    process.exit(1);
  });
