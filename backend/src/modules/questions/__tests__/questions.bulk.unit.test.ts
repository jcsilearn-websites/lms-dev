// biome-ignore-all lint/style/noNonNullAssertion: test fixtures
import { describe, expect, it } from 'vitest';
import {
  BULK_COLUMNS,
  bulkTemplateRows,
  contentHash,
  mapBulkHeader,
  parseBulkRow,
} from '../questions.bulk';

const header = mapBulkHeader(BULK_COLUMNS);
if (!header.ok) throw new Error(header.message);
const row = (cells: Partial<Record<(typeof BULK_COLUMNS)[number], string>>) =>
  BULK_COLUMNS.map((c) => cells[c] ?? '');
const skills = new Map([
  ['listening', 'id-l'],
  ['speaking', 'id-s'],
]);
const parse = (cells: Parameters<typeof row>[0], mayTagSkills = true) =>
  parseBulkRow(header.index, row(cells), { skills, mayTagSkills });
const tf = { type: 'true_false', question: 'Q', correct: 'true' } as const;

describe('bulk import rows', () => {
  it('every row of the template is valid', () => {
    const [head, ...rows] = bulkTemplateRows();
    expect(mapBulkHeader(head!).ok).toBe(true);
    for (const r of rows)
      expect(parseBulkRow(header.index, r, { skills, mayTagSkills: false }).errors).toEqual([]);
  });

  it('accepts a header with a byte order mark and no skills column', () => {
    expect(mapBulkHeader(['﻿type', 'question', 'correct']).ok).toBe(true);
    expect(mapBulkHeader([...BULK_COLUMNS, 'skills']).ok).toBe(false);
    expect(mapBulkHeader(['type', 'question']).ok).toBe(false);
  });

  it('keeps the accepted answers of a blank and the pairs of a matching question', () => {
    const blank = parse({ type: 'fill_blank', question: 'The ___', option_a: 'one|uno' });
    expect(blank.errors).toEqual([]);
    expect(JSON.stringify(blank.parsed!.answerKey)).toContain('uno');
    const match = parse({ type: 'matching', question: 'Match', option_a: 'a|b', option_b: 'c|d' });
    expect(match.errors).toEqual([]);
  });

  it.each([
    [{ ...tf, tags: '@x' }, 'tags'],
    [{ type: 'numeric', question: 'Q', correct: 'ten' }, 'correct'],
    [{ type: 'numeric', question: 'Q', correct: '1|-1' }, 'correct'],
    [{ type: 'numeric', question: 'Q', correct: '1|200%' }, 'correct'],
    [{ type: 'numeric', question: 'Q', correct: '1|0|0' }, 'correct'],
    [{ type: 'numeric', question: 'Q', correct: '' }, 'correct'],
    [{ type: 'numeric', question: 'Q', correct: '1', option_a: 'x' }, 'option_a'],
    [{ type: 'short_answer', question: 'Q', correct: ' | ' }, 'correct'],
    [{ type: 'short_answer', question: 'Q', correct: 'x'.repeat(201) }, 'correct'],
    [{ ...tf, question: 'x'.repeat(501) }, 'question'],
    [{ ...tf, type: 'speaking' }, 'type'],
    [{ type: 'ordering', question: 'Q', option_a: 'a', option_c: 'c' }, 'option_b'],
    [{ type: 'ordering', question: 'Q', option_a: 'a', option_b: 'b', correct: 'A' }, 'correct'],
    [{ type: 'matching', question: 'Q', option_a: 'a|b|c', option_b: 'd|e' }, 'option_a'],
    [{ ...tf, skills: 'unknown' }, 'skills'],
    [{ ...tf, skills: 'listening:0' }, 'skills'],
    [{ ...tf, skills: 'listening:1.5' }, 'skills'],
    [{ ...tf, skills: 'listening;listening' }, 'skills'],
  ])('refuses %o in column %s', (cells, column) => {
    const out = parse(cells);
    expect(out.parsed).toBeNull();
    expect(out.errors.map((e) => e.column)).toContain(column);
  });

  it.each(['=1+1 is what?', '+5', '-5', '@home'])(
    'a cell that starts like a formula is text: %s',
    (question) => {
      const out = parse({ ...tf, question });
      expect(out.errors).toEqual([]);
      expect(JSON.stringify(out.parsed!.presentation)).toContain(JSON.stringify(question));
    },
  );

  it('refuses a spreadsheet FORMULA cell, whatever it says', () => {
    const out = parseBulkRow(
      header.index,
      row({ ...tf, question: '=A1' }),
      { skills, mayTagSkills: false },
      new Set([1]),
    );
    expect(out.parsed).toBeNull();
    expect(out.errors).toEqual([
      { column: 'question', message: expect.stringContaining('formula') },
    ]);
  });

  it('numeric: value, absolute and percent tolerance, negative values; short answer: any of the accepted', () => {
    const key = (correct: string) =>
      parse({ type: 'numeric', question: 'Q', correct }).parsed!.answerKey;
    expect(key('-9.8')).toMatchObject({ value: -9.8, tolerance: 0, mode: 'absolute' });
    expect(key('+1e3|0.5')).toMatchObject({ value: 1000, tolerance: 0.5, mode: 'absolute' });
    expect(key('100|5%')).toMatchObject({ value: 100, tolerance: 5, mode: 'percent' });
    const short = parse({
      type: 'short_answer',
      question: 'Q',
      correct: '=SUM|-x| City of Paris ',
    });
    expect(short.parsed!.answerKey).toMatchObject({
      mode: 'auto',
      accepted: ['=SUM', '-x', 'City of Paris'],
    });
  });

  it('reads skills with weights, and refuses them without the permission', () => {
    expect(parse({ ...tf, skills: 'Listening:3; speaking' }).parsed!.skills).toEqual([
      { skillId: 'id-l', weight: 3 },
      { skillId: 'id-s', weight: 1 },
    ]);
    expect(parse({ ...tf, skills: 'listening' }, false).errors[0]!.column).toBe('skills');
  });

  it('hashes the cells, not the file: spaces and column order do not matter', () => {
    const a = parse(tf).canonical;
    const shuffled = mapBulkHeader(['correct', 'question', 'type']);
    if (!shuffled.ok) throw new Error(shuffled.message);
    const b = parseBulkRow(shuffled.index, [' true ', 'Q ', 'true_false'], {
      skills,
      mayTagSkills: false,
    }).canonical;
    expect(contentHash([a])).toBe(contentHash([b]));
    expect(contentHash([a])).not.toBe(contentHash([a, a]));
  });
});
