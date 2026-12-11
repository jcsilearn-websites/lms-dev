import { describe, expect, it } from 'vitest';
import { normalizeRichText } from '../../modules/content';
import { validateDefinition } from '../../program-package/definition';
import { buildDefinition } from '../definition';
import { allocate, uploadName } from '../install';
import { frontMatter, markdownToDoc } from '../markdown';
import { loadCurriculum } from '../source';

describe('lesson markdown', () => {
  it('turns headings, tables, code and a callout into rich text the product accepts', () => {
    const doc = markdownToDoc(
      '## H\n\n> **Key idea:** x\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```python runnable\nprint(1)\n```\n',
    );
    expect(normalizeRichText(doc).ok).toBe(true);
    expect((doc.content ?? []).map((n) => n.type)).toEqual([
      'heading',
      'blockquote',
      'table',
      'codeBlock',
    ]);
  });

  it('reads front matter with blank lines around its lists', () => {
    const f = frontMatter('---\n\nid: a\noutcomes:\n\n- one\n- two\n\n---\nbody');
    expect(f.data).toEqual({ id: 'a', outcomes: ['one', 'two'] });
  });
});

describe('the professional track definition', () => {
  it('is a valid program definition with twelve courses and the capstone', () => {
    const def = validateDefinition(buildDefinition(loadCurriculum()));
    expect(def.courses).toHaveLength(13);
    expect(def.completionRules.mandatory).toHaveLength(12);
    expect(def.final).toBe('final');
  });
});

describe('exit paper allocation and starter files', () => {
  it('shares the places in proportion and never takes more than a group has', () => {
    expect(allocate([10, 10, 10], 15)).toEqual([5, 5, 5]);
    expect(allocate([1, 29], 30)).toEqual([1, 29]);
    expect(allocate([3, 2], 30)).toEqual([3, 2]);
  });

  it('uploads a type the platform refuses as text', () => {
    expect(uploadName('policy.md')).toBe('policy.md.txt');
    expect(uploadName('tickets.csv')).toBe('tickets.csv');
  });
});
