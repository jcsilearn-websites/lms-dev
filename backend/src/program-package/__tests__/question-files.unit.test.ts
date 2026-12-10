import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapBulkHeader, parseBulkRow } from '../../modules/questions/questions.bulk';
import { bulkCells } from '../../modules/questions/questions.bulk.service';

// The question files shipped with the AI Industry Ready package are imported by hand (docs/ai-industry-ready-setup.md). Every row must
// pass the product's own import check, with the skills the package defines.

const dir = join(__dirname, '../../../program-packages');
const definition = JSON.parse(readFileSync(join(dir, 'ai-industry-ready.json'), 'utf8')) as {
  skills: { key: string }[];
};
const skills = new Map(definition.skills.map((s) => [s.key, s.key]));

describe('the AI Industry Ready question files', () => {
  it.each([
    ['AIIR-GEN', 15],
    ['AIIR-LLM', 15],
    ['AIIR-PBI', 15],
    ['AIIR-SEC', 27],
  ])('%s: every one of its %i rows passes the import check', (name, rows) => {
    const bytes = readFileSync(join(dir, 'ai-industry-ready-questions', `${name}.csv`));
    const [header = [], ...records] = bulkCells('csv', bytes);
    const mapped = mapBulkHeader(header);
    if (!mapped.ok) throw new Error(mapped.message);
    const failed = records
      .map((r, i) => ({
        row: i + 2,
        errors: parseBulkRow(mapped.index, r, { skills, mayTagSkills: true }).errors,
      }))
      .filter((r) => r.errors.length > 0);
    expect(failed).toEqual([]);
    expect(records).toHaveLength(rows);
  });
});
