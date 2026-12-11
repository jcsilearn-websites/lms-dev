import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { QuestionInput } from '../contracts';
import { frontMatter, markdownToDoc } from './markdown';
import type { AssignmentSource, BankQuestion, Blueprint, Curriculum, Lesson } from './types';

export function repositoryRoot(from = process.cwd()): string {
  let dir = from;
  while (!existsSync(join(dir, 'pnpm-workspace.yaml')) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}

export const packageDir = (root: string) =>
  join(root, 'backend', 'program-packages', 'ai-industry-ready-pro');
export const docsDir = (root: string) => join(root, 'docs', 'curriculum');
export const assetPath = (root: string, assignmentId: string, name: string) =>
  join(packageDir(root), 'assets', assignmentId, name);

const read = (path: string) => readFileSync(path, 'utf8').replace(/^\uFEFF/, '');

export function loadCurriculum(root = repositoryRoot()): Curriculum {
  const blueprint = JSON.parse(read(join(docsDir(root), 'blueprint.json'))) as Blueprint;
  const dir = packageDir(root);
  const problems: string[] = [];
  const lessons = new Map<string, Lesson>();
  const banks = new Map<string, BankQuestion[]>();
  const assignments = new Map<string, AssignmentSource>();
  const guard = (path: string, work: () => void) => {
    try {
      work();
    } catch (err) {
      problems.push(`${path}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  for (const d of blueprint.domains)
    for (const level of d.levels)
      for (const m of level.modules)
        for (const l of m.lessons) {
          const path = join(dir, 'lessons', level.courseCode, `${l.id}.md`);
          if (!existsSync(path)) continue;
          guard(path, () => {
            const { data, body } = frontMatter(read(path));
            const list = (k: string) => (Array.isArray(data[k]) ? (data[k] as string[]) : []);
            lessons.set(l.id, {
              id: String(data.id ?? ''),
              courseCode: level.courseCode,
              title: String(data.title ?? ''),
              minutes: Number(data.minutes ?? 0),
              prerequisites: list('prerequisites'),
              outcomes: list('outcomes'),
              body,
            });
          });
        }

  const bankDir = join(dir, 'questions');
  if (existsSync(bankDir))
    for (const file of readdirSync(bankDir).filter((f) => f.endsWith('.json')))
      guard(join(bankDir, file), () => {
        const rows = JSON.parse(read(join(bankDir, file))) as BankQuestion[];
        if (!Array.isArray(rows)) throw new Error('a question file is a JSON array');
        // the final bank is written per domain (AIIRP-CAP-llm.json, ...) and read as one bank
        const code = file.slice(0, -5).replace(/^(AIIRP-CAP)-[a-z]+$/, '$1');
        banks.set(code, [...(banks.get(code) ?? []), ...rows]);
      });

  const asgDir = join(dir, 'assignments');
  if (existsSync(asgDir))
    for (const file of readdirSync(asgDir).filter((f) => f.endsWith('.json')))
      guard(join(asgDir, file), () => {
        const a = JSON.parse(read(join(asgDir, file))) as AssignmentSource;
        assignments.set(a.id, a);
      });

  return { root, blueprint, lessons, banks, assignments, problems };
}

/** One line of rich text (an option, a pair, a step) or a whole block (a stem, an explanation). */
const doc = (s: string) => markdownToDoc(s) as never;

/** The tag a module quiz (or the held-out exit exam) draws from. */
export const poolTag = (moduleId: string, exit: boolean) => `${exit ? 'x' : 'q'}-${moduleId}`;
export const finalTag = (domainKey: string) => `final-${domainKey}`;

/** What the question service is given. `tags` are the pools the question is drawn from. */
export function questionInput(q: BankQuestion, tags: string[]): QuestionInput {
  const input: QuestionInput = {
    type: q.type,
    difficulty: q.difficulty,
    stem: doc(q.stem),
    explanation: doc(q.explanation),
    tags,
  };
  if (q.type === 'single_choice' || q.type === 'multiple_choice') {
    input.options = (q.options ?? []).map((o) => ({
      text: doc(o.text),
      correct: o.correct === true,
    }));
    if (q.type === 'multiple_choice') input.partialCredit = q.partialCredit !== false;
  } else if (q.type === 'true_false') {
    if (q.answer !== undefined) input.trueIsCorrect = q.answer;
  } else if (q.type === 'matching') {
    input.pairs = (q.pairs ?? []).map(([l, r]) => ({ left: doc(l), right: doc(r) }));
  } else if (q.type === 'ordering') {
    input.sequence = (q.sequence ?? []).map((s) => ({ text: doc(s) }));
  } else if (q.type === 'fill_blank') {
    input.blanks = (q.blanks ?? []).map((accepted) => ({ accepted }));
  } else if (q.type === 'numeric' && q.numeric) {
    input.numeric = {
      value: q.numeric.value,
      tolerance: q.numeric.tolerance ?? 0,
      mode: 'absolute',
    };
  }
  return input;
}
