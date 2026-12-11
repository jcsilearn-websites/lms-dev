import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadDotEnv } from '../config/env';
import { checkCurriculum, type LevelStats } from '../curriculum/check';
import { runSnippets } from '../curriculum/snippets';
import { docsDir, loadCurriculum, repositoryRoot } from '../curriculum/source';

// `pnpm curriculum:check` (the coverage gate; --stats writes docs/curriculum/stats.md) and `pnpm curriculum:snippets` (runs the lesson code and
// writes docs/curriculum/snippets.md). --only <COURSECODE> looks at one course.

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { only: { type: 'string' }, stats: { type: 'boolean' } },
});
const root = repositoryRoot();
const curriculum = loadCurriculum(root);

const table = (rows: LevelStats[]) =>
  [
    '| Course | Lessons | Words | Quiz questions | Exit questions | Scenario | Types | Difficulty | Bloom |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((s) => {
      const show = (r: Record<string, number>) =>
        Object.entries(r)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ');
      return `| ${s.courseCode} | ${s.lessons} | ${s.words} | ${s.quiz} | ${s.exit} | ${s.scenario} | ${show(s.types)} | ${show(s.difficulty)} | ${show(s.bloom)} |`;
    }),
  ].join('\n');

if (positionals[0] === 'snippets') {
  loadDotEnv();
  const results = await runSnippets(curriculum, {
    sqlUrl: process.env.TEST_DATABASE_URL,
    only: values.only,
  });
  const failed = results.filter((r) => r.error);
  for (const r of failed)
    console.error(`${r.lesson} block ${r.index + 1} (${r.language}): ${r.error}`);
  const ran = results.filter((r) => r.verified === 'ran').length;
  console.log(
    `${results.length} marked blocks: ${ran} ran, ${results.length - ran} checked against documentation only, ${failed.length} failed`,
  );
  if (!values.only)
    writeFileSync(
      join(docsDir(root), 'snippets.md'),
      [
        '# Code in the lessons and how each block was verified',
        '',
        '`ran`: executed by `pnpm curriculum:snippets`. `docs`: could not be executed here (DAX, M, code needing a library or a network); its syntax was checked against documentation by the writer and not by execution.',
        '',
        '| Lesson | Block | Language | Verified |',
        '|---|---|---|---|',
        ...results.map(
          (r) =>
            `| ${r.lesson} | ${r.index + 1} | ${r.language} | ${r.error ? 'FAILED' : r.verified} |`,
        ),
        '',
      ].join('\n'),
    );
  process.exit(failed.length ? 1 : 0);
}

const result = checkCurriculum(curriculum, { only: values.only });
for (const p of result.problems) console.error(`- ${p}`);
for (const w of result.warnings) console.warn(`warning: ${w}`);
console.log(table(result.levels));
const total = result.singleChoice || 1;
const distribution = result.positions
  .map((n, i) => `${'ABCDEFGHIJ'[i]} ${n} (${Math.round((100 * n) / total)}%)`)
  .join(', ');
const longest = `correct option strictly the longest in ${result.correctStrictlyLongest} of ${result.singleChoice} single-choice questions (${Math.round((100 * result.correctStrictlyLongest) / total)}%)`;
console.log(`final bank: ${result.finalBank}\nanswer positions: ${distribution}\n${longest}`);
if (values.stats && !values.only)
  writeFileSync(
    join(docsDir(root), 'stats.md'),
    `# Curriculum numbers (written by \`pnpm curriculum:check --stats\`)\n\n${table(result.levels)}\n\n- Final bank: ${result.finalBank}\n- Answer positions of single-choice questions as written: ${distribution} (the platform also shuffles options per attempt)\n- The ${longest}\n- Problems found by the check: ${result.problems.length}\n`,
  );
console.log(
  result.problems.length ? `${result.problems.length} problem(s)` : 'curriculum check: complete',
);
process.exit(result.problems.length ? 1 : 0);
