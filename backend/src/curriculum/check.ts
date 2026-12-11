import { existsSync } from 'node:fs';
import { normalizeRichText } from '../modules/content';
import { buildVersion } from '../modules/questions';
import { fences, markdownToDoc } from './markdown';
import { assetPath, poolTag, questionInput } from './source';
import type { BankQuestion, BlueprintLevel, Curriculum, Lesson, RichNode } from './types';

// The coverage gate (`pnpm curriculum:check`): every topic has a lesson, every lesson questions, every outcome is tested, every level has a
// practical, and every file is something the product accepts (rich text and questions go through the product's own validators).

export const SECTIONS = [
  'Core explanation',
  'Worked example',
  'Common mistakes',
  'How this is done in industry',
  'Check yourself',
  'Do this now',
  'Practise it',
  'Further study',
];
export const MIN_WORDS = { f: 1000, p: 1100, a: 1200 } as const;
export const MIN_EXIT = 36;
const MARKED = new Set(['python', 'sql', 'sh', 'dax', 'm']);

export const words = (markdown: string) => markdown.split(/\s+/).filter((w) => /\w/.test(w)).length;

export interface LevelStats {
  courseCode: string;
  domain: string;
  level: string;
  lessons: number;
  words: number;
  quiz: number;
  exit: number;
  scenario: number;
  types: Record<string, number>;
  difficulty: Record<string, number>;
  bloom: Record<string, number>;
}
export interface CheckResult {
  problems: string[];
  warnings: string[];
  levels: LevelStats[];
  finalBank: number;
  positions: number[];
  singleChoice: number;
  correctStrictlyLongest: number;
}

const count = (into: Record<string, number>, key: string) => {
  into[key] = (into[key] ?? 0) + 1;
};

function checkLesson(
  lesson: Lesson | undefined,
  expected: { id: string; title: string; topics: unknown[] },
  level: BlueprintLevel,
  problems: string[],
): number {
  const at = `lesson ${expected.id}`;
  if (!lesson) {
    problems.push(`${at}: no file`);
    return 0;
  }
  if (lesson.id !== expected.id) problems.push(`${at}: front matter says id "${lesson.id}"`);
  if (!lesson.title) problems.push(`${at}: no title`);
  if (!(lesson.minutes > 0)) problems.push(`${at}: no minutes`);
  if (lesson.outcomes.length < 3 || lesson.outcomes.length > 5)
    problems.push(`${at}: ${lesson.outcomes.length} outcomes (3 to 5)`);
  for (const o of lesson.outcomes)
    if (/^(understand|learn|know|appreciate)\b/i.test(o))
      problems.push(`${at}: outcome is not measurable: "${o}"`);
  const body = lesson.body;
  let doc: RichNode;
  try {
    doc = markdownToDoc(body);
  } catch (err) {
    problems.push(`${at}: ${(err as Error).message}`);
    return words(body);
  }
  const valid = normalizeRichText(doc);
  if (!valid.ok)
    problems.push(`${at}: ${valid.problems.map((p) => `${p.path} ${p.message}`).join('; ')}`);
  if (JSON.stringify(doc).length > 190_000) problems.push(`${at}: too large to store`);
  const heading = (n: RichNode) => (n.content ?? []).map((c) => c.text ?? '').join('');
  const h2 = (doc.content ?? [])
    .filter((n) => n.type === 'heading' && n.attrs?.level === 2)
    .map(heading);
  if (h2.join('|') !== SECTIONS.join('|'))
    problems.push(`${at}: the ## sections must be exactly: ${SECTIONS.join(', ')}`);
  let inCore = false;
  let subsections = 0;
  for (const n of doc.content ?? []) {
    if (n.type !== 'heading') continue;
    if (n.attrs?.level === 2) inCore = heading(n) === SECTIONS[0];
    else if (inCore) subsections += 1;
  }
  if (subsections < expected.topics.length)
    problems.push(
      `${at}: ${subsections} subsections under Core explanation for ${expected.topics.length} topics`,
    );
  for (const f of fences(body))
    if (MARKED.has(f.language) && f.marker !== 'runnable' && f.marker !== 'docs')
      problems.push(`${at}: a ${f.language} block is not marked runnable or docs`);
  const n = words(body);
  if (n < MIN_WORDS[level.key])
    problems.push(`${at}: ${n} words (at least ${MIN_WORDS[level.key]})`);
  return n;
}

export const normalized = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2),
  );
export const similarity = (a: Set<string>, b: Set<string>) => {
  let both = 0;
  for (const w of a) if (b.has(w)) both += 1;
  return both / (a.size + b.size - both || 1);
};

function checkQuestion(q: BankQuestion, tags: string[], problems: string[]) {
  const at = `question ${q.id}`;
  if (!['easy', 'medium', 'hard'].includes(q.difficulty)) problems.push(`${at}: difficulty`);
  if (!['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create'].includes(q.bloom))
    problems.push(`${at}: bloom`);
  if (!q.explanation || q.explanation.length < 40) problems.push(`${at}: explanation too short`);
  const options = (q.options ?? []).map((o) => o.text);
  if (options.some((o) => /\b(all|none|both) of the (above|these)\b/i.test(o)))
    problems.push(`${at}: "all / none of the above"`);
  if (new Set(options.map((o) => o.trim().toLowerCase())).size !== options.length)
    problems.push(`${at}: two options are the same`);
  if (q.type === 'fill_blank' && (q.stem.match(/_{3,}/g)?.length ?? 0) !== (q.blanks?.length ?? 0))
    problems.push(`${at}: the number of ___ and of blanks differ`);
  try {
    buildVersion(questionInput(q, tags));
  } catch (err) {
    const e = err as { details?: { path: string; message: string }[]; message: string };
    problems.push(
      `${at}: ${e.details?.map((d) => `${d.path} ${d.message}`).join('; ') ?? e.message}`,
    );
  }
}

export function checkCurriculum(
  c: Curriculum,
  opts: { only?: string | undefined } = {},
): CheckResult {
  const problems = [...c.problems];
  const warnings: string[] = [];
  const levels: LevelStats[] = [];
  const positions: number[] = [];
  let singleChoice = 0;
  let correctStrictlyLongest = 0;
  const seen = new Map<string, string>();
  const stems: { id: string; words: Set<string> }[] = [];

  const note = (q: BankQuestion) => {
    const prior = seen.get(q.id);
    if (prior !== undefined) problems.push(`question id ${q.id} is used twice`);
    seen.set(q.id, q.id);
    const w = normalized(`${q.stem} ${(q.options ?? []).map((o) => o.text).join(' ')}`);
    for (const other of stems)
      if (similarity(w, other.words) > 0.8)
        problems.push(`questions ${other.id} and ${q.id} are near-duplicates`);
    stems.push({ id: q.id, words: w });
    if (q.type !== 'single_choice' || !q.options) return;
    singleChoice += 1;
    const i = q.options.findIndex((o) => o.correct);
    positions[i] = (positions[i] ?? 0) + 1;
    const length = q.options[i]?.text.length ?? 0;
    if (q.options.every((o, j) => j === i || o.text.length < length)) correctStrictlyLongest += 1;
  };

  for (const d of c.blueprint.domains)
    for (const level of d.levels) {
      if (opts.only && level.courseCode !== opts.only) continue;
      const stats: LevelStats = {
        courseCode: level.courseCode,
        domain: d.key,
        level: level.title,
        lessons: 0,
        words: 0,
        quiz: 0,
        exit: 0,
        scenario: 0,
        types: {},
        difficulty: {},
        bloom: {},
      };
      levels.push(stats);
      const bank = c.banks.get(level.courseCode) ?? [];
      const lessonIds = new Set(level.modules.flatMap((m) => m.lessons.map((l) => l.id)));
      for (const m of level.modules) {
        for (const l of m.lessons) {
          const lesson = c.lessons.get(l.id);
          stats.words += checkLesson(lesson, l, level, problems);
          if (lesson) stats.lessons += 1;
          const mine = bank.filter((q) => q.lesson === l.id);
          if (mine.length < 4) problems.push(`lesson ${l.id}: only ${mine.length} questions`);
          for (const [i] of (lesson?.outcomes ?? []).entries())
            if (!mine.some((q) => q.outcomes?.includes(i + 1)))
              problems.push(`lesson ${l.id}: outcome ${i + 1} is not tested by any question`);
        }
        const quiz = bank.filter(
          (q) => q.pool !== 'exit' && m.lessons.some((l) => l.id === q.lesson),
        );
        if (quiz.length < m.quizSize)
          problems.push(`${m.id}: ${quiz.length} quiz questions for a quiz of ${m.quizSize}`);
      }
      for (const q of bank) {
        if (!lessonIds.has(q.lesson))
          problems.push(`question ${q.id}: unknown lesson "${q.lesson}"`);
        const module = level.modules.find((m) => m.lessons.some((l) => l.id === q.lesson));
        checkQuestion(q, module ? [poolTag(module.id, q.pool === 'exit'), q.lesson] : [], problems);
        note(q);
        if (q.pool === 'exit') stats.exit += 1;
        else stats.quiz += 1;
        if (q.scenario) stats.scenario += 1;
        count(stats.types, q.type);
        count(stats.difficulty, q.difficulty);
        count(stats.bloom, q.bloom);
      }
      if (stats.quiz < level.minQuestions)
        problems.push(
          `${level.courseCode}: ${stats.quiz} quiz questions (at least ${level.minQuestions})`,
        );
      if (stats.exit < MIN_EXIT)
        problems.push(`${level.courseCode}: ${stats.exit} exit questions (at least ${MIN_EXIT})`);
      if (level.key === 'a' && bank.length && stats.scenario / bank.length < 0.6)
        problems.push(`${level.courseCode}: under 60 % scenario questions`);
      const used = Object.keys(stats.types).filter(
        (t) => t !== 'single_choice' && t !== 'multiple_choice',
      );
      if (bank.length && used.length < 3)
        warnings.push(`${level.courseCode}: only ${used.length} other question types`);
      if (!c.assignments.has(level.assignment))
        problems.push(`${level.courseCode}: no assignment "${level.assignment}"`);
    }

  let finalBank = 0;
  if (!opts.only) {
    const cap = c.blueprint.capstone;
    const bank = c.banks.get(cap.courseCode) ?? [];
    finalBank = bank.length;
    if (bank.length < cap.finalBankMin)
      problems.push(`final bank: ${bank.length} questions (at least ${cap.finalBankMin})`);
    for (const q of bank) {
      const domain = c.blueprint.domains.find((d) => q.lesson?.startsWith(`${d.key}-`));
      if (!domain || !c.lessons.has(q.lesson))
        problems.push(`question ${q.id}: unknown lesson "${q.lesson}"`);
      checkQuestion(q, [], problems);
      note(q);
    }
    for (const id of cap.assignments)
      if (!c.assignments.has(id)) problems.push(`capstone assignment "${id}" is missing`);
  }

  for (const a of c.assignments.values()) {
    const at = `assignment ${a.id}`;
    const crit = a.rubric?.criteria ?? [];
    if (crit.length < 5 || crit.length > 6)
      problems.push(`${at}: ${crit.length} criteria (5 or 6)`);
    if (crit.some((x) => x.levels.length !== 4)) problems.push(`${at}: 4 levels per criterion`);
    const top = crit.reduce((s, x) => s + Math.max(...x.levels.map((l) => l.points)), 0);
    if (top !== a.maxPoints)
      problems.push(`${at}: the top levels sum to ${top}, not ${a.maxPoints}`);
    if (!/AI/.test(a.brief) || !/disclos/i.test(a.brief))
      problems.push(`${at}: the brief needs the AI-use and disclosure note`);
    for (const name of a.assets ?? [])
      if (!existsSync(assetPath(c.root, a.id, name))) problems.push(`${at}: asset ${name} missing`);
    try {
      const valid = normalizeRichText(markdownToDoc(a.brief));
      if (!valid.ok) problems.push(`${at}: ${valid.problems[0]?.message}`);
    } catch (err) {
      problems.push(`${at}: ${(err as Error).message}`);
    }
  }
  if (singleChoice > 40 && correctStrictlyLongest / singleChoice > 0.4)
    problems.push(
      `the correct option is strictly the longest in ${correctStrictlyLongest} of ${singleChoice} questions`,
    );
  return {
    problems,
    warnings,
    levels,
    finalBank,
    positions,
    singleChoice,
    correctStrictlyLongest,
  };
}
