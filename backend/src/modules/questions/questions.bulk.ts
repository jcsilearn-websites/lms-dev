import { createHash } from 'node:crypto';
import type { QuestionInput } from '../../contracts';
import { csvLine } from '../../core/csv';
import {
  COLUMNS,
  cellProblem,
  mapHeader,
  OPTION_COLUMNS,
  parseRow,
  type RowError,
} from './questions.csv';
import { InvalidQuestionError } from './questions.errors';
import { buildVersion } from './questions.keys';

// Bulk import (step 15 B): the columns of the CSV import plus `skills`, for CSV and XLSX alike. Besides the choice types a
// spreadsheet can carry fill in the blanks, ordering and matching in the option columns, and numeric and short-answer questions in
// `correct`: numeric "9.8", "9.8|0.1" (absolute tolerance) or "9.8|5%"; short answer "Paris|City of Paris" (any of them is right).
// Pure functions.

export const BULK_COLUMNS = [...COLUMNS, 'skills'] as const;
export const MAX_BULK_ROWS = 5000;
export const MAX_BULK_BYTES = 5 * 1024 * 1024;

export function bulkTemplateRows(): string[][] {
  const row = (cells: Partial<Record<(typeof BULK_COLUMNS)[number], string>>) =>
    BULK_COLUMNS.map((c) => cells[c] ?? '');
  return [
    [...BULK_COLUMNS],
    row({
      type: 'single_choice',
      question: 'Which planet is closest to the Sun?',
      option_a: 'Venus',
      option_b: 'Mercury',
      correct: 'B',
      difficulty: 'easy',
      tags: 'astronomy;planets',
    }),
    row({
      type: 'multiple_choice',
      question: 'Which of these are prime numbers?',
      option_a: '2',
      option_b: '4',
      option_c: '7',
      correct: 'A;C',
      partial_credit: 'yes',
    }),
    row({ type: 'true_false', question: 'The Earth orbits the Sun.', correct: 'true' }),
    row({
      type: 'fill_blank',
      question: 'The capital of India is ___ and of Japan ___.',
      option_a: 'New Delhi|Delhi',
      option_b: 'Tokyo',
      partial_credit: 'yes',
    }),
    row({ type: 'numeric', question: 'What is g in m/s²?', correct: '9.8|0.1' }),
    row({
      type: 'short_answer',
      question: 'Which city is the capital of France?',
      correct: 'Paris|City of Paris',
    }),
    row({
      type: 'ordering',
      question: 'Put the numbers in rising order.',
      option_a: 'one',
      option_b: 'two',
      option_c: 'three',
    }),
    row({
      type: 'matching',
      question: 'Match each country with its capital.',
      option_a: 'France|Paris',
      option_b: 'Egypt|Cairo',
    }),
  ];
}
export const bulkTemplateCsv = (): string =>
  bulkTemplateRows()
    .map((r) => csvLine(r))
    .join('');

export type BulkHeader = { ok: true; index: Map<string, number> } | { ok: false; message: string };

export function mapBulkHeader(header: readonly string[]): BulkHeader {
  const clean = header.map((h) =>
    h
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase(),
  );
  const skills = clean.indexOf('skills');
  if (clean.lastIndexOf('skills') !== skills)
    return { ok: false, message: 'Unknown column: skills (twice)' };
  const rest = mapHeader(header.map((h, i) => (i === skills ? '' : h)));
  if (!rest.ok) return rest;
  const index = new Map<string, number>(rest.index);
  if (skills >= 0) index.set('skills', skills);
  return { ok: true, index };
}

export interface BulkContext {
  /** skill key -> id, the college's active skills */
  skills: ReadonlyMap<string, string>;
  mayTagSkills: boolean;
}
export interface BulkRow {
  errors: RowError[];
  parsed: {
    type: string;
    difficulty: string;
    tags: string[];
    presentation: unknown;
    answerKey: unknown;
    skills: { skillId: string; weight: number }[];
  } | null;
  /** what the content hash is made of */
  canonical: string[];
}

const doc = (text: string) => ({
  type: 'doc' as const,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const YES = new Set(['yes', 'y', 'true', '1']);

function parseSkills(cell: string, c: BulkContext, errors: RowError[]) {
  const out: { skillId: string; weight: number }[] = [];
  const bad = (message: string) => errors.push({ column: 'skills', message });
  const parts = cell
    .split(/[;,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return out;
  if (!c.mayTagSkills) {
    bad('only someone who may manage skills can tag them: leave this column empty');
    return out;
  }
  if (parts.length > 10) bad('at most 10 skills for a question');
  for (const p of parts) {
    const [key = '', weight = '1', extra] = p.split(':').map((x) => x.trim());
    const id = c.skills.get(key.toLowerCase());
    const w = Number(weight);
    if (!id) bad(`there is no skill "${key.slice(0, 40)}"`);
    else if (extra !== undefined || !Number.isInteger(w) || w < 1 || w > 100)
      bad(`the weight of "${key.slice(0, 40)}" must be a whole number from 1 to 100`);
    else if (out.some((x) => x.skillId === id)) bad(`"${key.slice(0, 40)}" is there twice`);
    else out.push({ skillId: id, weight: w });
  }
  return out;
}

/** fill in the blanks, ordering, matching: the option columns hold the parts */
function parsePartsRow(
  type: 'fill_blank' | 'ordering' | 'matching',
  cell: (c: string) => string,
  errors: RowError[],
): BulkRow['parsed'] | null {
  const bad = (column: string, message: string) => errors.push({ column, message });
  const options = OPTION_COLUMNS.map((c) => cell(c));
  const last = options.reduce((n, v, i) => (v ? i + 1 : n), 0);
  for (let i = 0; i < last; i++)
    if (!options[i]) bad(OPTION_COLUMNS[i] as string, 'is empty between filled options');
  const filled = options.slice(0, last).filter(Boolean);
  const difficulty = cell('difficulty').toLowerCase() || 'medium';
  if (!['easy', 'medium', 'hard'].includes(difficulty))
    bad('difficulty', 'must be easy, medium or hard');
  if (!cell('question')) bad('question', 'is required');
  if (cell('correct')) bad('correct', 'leave it empty for this type: the options hold the answer');
  const input: QuestionInput = {
    type,
    difficulty: difficulty as 'easy',
    stem: doc(cell('question') || ' ') as never,
    tags: cell('tags')
      .split(/[;,]/)
      .map((t) => t.trim())
      .filter(Boolean),
    partialCredit: YES.has(cell('partial_credit').toLowerCase()),
  };
  if (cell('explanation')) input.explanation = doc(cell('explanation')) as never;
  if (type === 'fill_blank') input.blanks = filled.map((v) => ({ accepted: v.split('|') }));
  else if (type === 'ordering') input.sequence = filled.map((v) => ({ text: doc(v) as never }));
  else
    input.pairs = filled.map((v, i) => {
      const [left = '', right = '', extra] = v.split('|').map((x) => x.trim());
      if (!left || !right || extra !== undefined)
        bad(OPTION_COLUMNS[i] as string, 'must be "left|right"');
      return { left: doc(left || ' ') as never, right: doc(right || ' ') as never };
    });
  if (errors.length > 0) return null;
  try {
    const b = buildVersion(input);
    return {
      type: b.type,
      difficulty: b.difficulty,
      tags: b.tags,
      presentation: b.presentation,
      answerKey: b.answerKey,
      skills: [],
    };
  } catch (err) {
    if (!(err instanceof InvalidQuestionError)) throw err;
    for (const d of err.details ?? []) bad('question', `${d.path}: ${d.message}`);
    return null;
  }
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const numberOf = (text: string): number | null => {
  const n = NUMBER.test(text) ? Number(text) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

/** numeric and short answer: the answer is in `correct`, the option columns stay empty */
function parseTypedRow(
  type: 'numeric' | 'short_answer',
  cell: (c: string) => string,
  errors: RowError[],
): BulkRow['parsed'] | null {
  const bad = (column: string, message: string) => errors.push({ column, message });
  for (const c of OPTION_COLUMNS) if (cell(c)) bad(c, 'leave it empty for this type');
  const difficulty = cell('difficulty').toLowerCase() || 'medium';
  if (!['easy', 'medium', 'hard'].includes(difficulty))
    bad('difficulty', 'must be easy, medium or hard');
  if (!cell('question')) bad('question', 'is required');
  const input: QuestionInput = {
    type,
    difficulty: difficulty as 'easy',
    stem: doc(cell('question') || ' ') as never,
    tags: cell('tags')
      .split(/[;,]/)
      .map((t) => t.trim())
      .filter(Boolean),
  };
  if (cell('explanation')) input.explanation = doc(cell('explanation')) as never;
  const parts = cell('correct')
    .split('|')
    .map((p) => p.trim());
  if (type === 'numeric') {
    const [valueText = '', toleranceText, extra] = parts;
    const value = numberOf(valueText);
    const percent = toleranceText?.endsWith('%') === true;
    const tolerance =
      toleranceText === undefined
        ? 0
        : numberOf(percent ? toleranceText.slice(0, -1) : toleranceText);
    if (value === null || tolerance === null || tolerance < 0 || extra !== undefined)
      bad('correct', 'must be a number, "number|tolerance" or "number|percent%"');
    else input.numeric = { value, tolerance, mode: percent ? 'percent' : 'absolute' };
  } else {
    const accepted = parts.filter(Boolean);
    if (accepted.length === 0) bad('correct', 'give the accepted answers, separated by "|"');
    else if (accepted.length > 30 || accepted.some((a) => a.length > 200))
      bad('correct', 'at most 30 accepted answers of at most 200 characters');
    input.shortAnswer = { mode: 'auto', accepted };
  }
  if (errors.length > 0) return null;
  try {
    const b = buildVersion(input);
    return {
      type: b.type,
      difficulty: b.difficulty,
      tags: b.tags,
      presentation: b.presentation,
      answerKey: b.answerKey,
      skills: [],
    };
  } catch (err) {
    if (!(err instanceof InvalidQuestionError)) throw err;
    for (const d of err.details ?? []) bad('correct', d.message);
    return null;
  }
}

export function parseBulkRow(
  index: ReadonlyMap<string, number>,
  record: readonly string[],
  context: BulkContext,
  /** columns of the file that hold a spreadsheet FORMULA (XLSX only): what the author sees there is not what the cell says */
  formulaColumns: ReadonlySet<number> = new Set(),
): BulkRow {
  const cell = (c: string): string => (record[index.get(c) ?? -1] ?? '').trim();
  const canonical = BULK_COLUMNS.map((c) => cell(c));
  const errors: RowError[] = [];
  for (const c of BULK_COLUMNS) {
    const problem = formulaColumns.has(index.get(c) ?? -1)
      ? 'is a spreadsheet formula: type it as text (start it with an apostrophe)'
      : cellProblem(cell(c));
    if (problem) errors.push({ column: c, message: problem });
  }
  if (errors.length > 0) return { errors, parsed: null, canonical };
  const type = cell('type').toLowerCase().replace(/[ -]/g, '_');
  let parsed: BulkRow['parsed'] = null;
  if (type === 'fill_blank' || type === 'ordering' || type === 'matching') {
    parsed = parsePartsRow(type, cell, errors);
  } else if (type === 'numeric' || type === 'short_answer') {
    parsed = parseTypedRow(type, cell, errors);
  } else {
    const r = parseRow(index as never, record);
    const types =
      'single_choice, multiple_choice, true_false, numeric, short_answer, fill_blank, ordering or matching';
    errors.push(
      ...r.errors.map((e) =>
        e.column === 'type' ? { column: 'type', message: `must be ${types}` } : e,
      ),
    );
    if (r.parsed) parsed = { ...r.parsed, skills: [] };
  }
  const skills = parseSkills(cell('skills'), context, errors);
  if (errors.length > 0 || !parsed) return { errors, parsed: null, canonical };
  return { errors, parsed: { ...parsed, skills }, canonical };
}

/** The same rows give the same hash, whatever the file format they came in. */
export function contentHash(rows: readonly string[][]): string {
  const h = createHash('sha256');
  for (const r of rows) h.update(`${JSON.stringify(r)}\n`);
  return h.digest('hex');
}
