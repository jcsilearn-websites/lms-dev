import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { csvLine } from '../csv';

// The OUTPUT half of the formula-injection rule. Imports accept text that starts with = + - @ (a question may), so every file that leaves
// the product must make such a cell harmless: one CSV writer does it, and nothing may write CSV beside it.

const SRC = path.resolve(import.meta.dirname, '../..');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.ts') && !f.includes('__tests__'));
const read = (f: string) => readFileSync(path.join(SRC, f), 'utf8');

describe('CSV exports', () => {
  it.each(['=1+1', '+1', '-1', '@x', '\t=1', '\r=1'])('neutralises a cell starting %j', (v) => {
    expect(csvLine([v]).replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('no code builds a CSV file except through core/csv', () => {
    // hand-made CSV shows itself by its quoting rule
    const quoting = files.filter(
      (f) => f !== 'core/csv.ts' && /replace(All)?\([^)]*'""'/.test(read(f)),
    );
    expect(quoting).toEqual([]);
    // every service or file that produces CSV content imports the writer
    const producers = files.filter(
      (f) => /csvLine\(|csvCell\(/.test(read(f)) && f !== 'core/csv.ts',
    );
    for (const f of producers)
      expect(read(f), f).toMatch(
        /from '(\.\.\/)+core\/csv'|from '\.\/csv'|from '\.\/imports\.csv'/,
      );
  });
});
