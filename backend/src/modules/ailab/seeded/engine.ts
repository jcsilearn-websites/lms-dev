import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { zipStream } from '../../../core/zip';
import { parseDecimal, textKey, withinTolerance } from './decimal';
import { createRng, deriveSeed } from './prng';
import { definitionOf } from './registry';
import type { ChallengeDefinition, GeneratedFile, Params } from './types';

// ONE engine for every seeded challenge (ADR 0034): datasets are never stored, they are regenerated from the member's seed; only the
// computed ANSWER KEY is kept, in a small in-process LRU (a cache of a pure function: a miss costs a few milliseconds).

export interface Dataset {
  definition: ChallengeDefinition;
  seedVersion: number;
  files: GeneratedFile[];
  params: Params;
}

export interface QuestionResult {
  id: string;
  correct: boolean;
}

export function createSeededEngine(opts: {
  secret: string;
  seedVersion: number;
  cacheSize?: number;
}) {
  const max = opts.cacheSize ?? 500;
  const keys = new Map<string, Record<string, string>>();

  const seed = (tenantId: string, memberId: string, key: string) =>
    deriveSeed(opts.secret, tenantId, memberId, key, opts.seedVersion);

  function dataset(tenantId: string, memberId: string, key: string): Dataset {
    const definition = definitionOf(key);
    if (!definition) throw new Error(`unknown challenge definition: ${key}`);
    const { files, params } = definition.generate(createRng(seed(tenantId, memberId, key)));
    return { definition, seedVersion: opts.seedVersion, files, params };
  }

  return {
    seedVersion: opts.seedVersion,
    dataset,

    /** the expected values of ONE member (cached): staff verification and grading only; never in a learner response */
    answerKey(tenantId: string, memberId: string, key: string): Record<string, string> {
      const definition = definitionOf(key);
      if (!definition) throw new Error(`unknown challenge definition: ${key}`);
      const k = `${tenantId}|${memberId}|${key}|${definition.version}|${opts.seedVersion}`;
      const hit = keys.get(k);
      if (hit) {
        keys.delete(k);
        keys.set(k, hit); // most recently used last
        return hit;
      }
      const d = dataset(tenantId, memberId, key);
      const value = definition.answerKey(d.files, d.params);
      keys.set(k, value);
      if (keys.size > max) keys.delete(keys.keys().next().value as string);
      return value;
    },

    /** the question texts of ONE member (the named month and category come from the seed) */
    questions(
      tenantId: string,
      memberId: string,
      key: string,
    ): { id: string; kind: string; text: string }[] {
      const d = dataset(tenantId, memberId, key);
      return d.definition.questions.map((q) => ({
        id: q.id,
        kind: q.kind,
        text: q.text(d.params),
      }));
    },

    /** per-question correct / incorrect; a missing or unreadable answer is incorrect */
    grade(
      tenantId: string,
      memberId: string,
      key: string,
      answers: Record<string, string>,
    ): QuestionResult[] {
      const definition = definitionOf(key) as ChallengeDefinition;
      const expected = this.answerKey(tenantId, memberId, key);
      return definition.questions.map((q) => {
        const given = answers[q.id];
        const want = expected[q.id];
        if (given === undefined || want === undefined) return { id: q.id, correct: false };
        if (q.kind === 'text') return { id: q.id, correct: textKey(given) === textKey(want) };
        const a = parseDecimal(given);
        const e = parseDecimal(want);
        return {
          id: q.id,
          correct: a !== null && e !== null && withinTolerance(a, e, q.tolerance),
        };
      });
    },

    /** deterministic: the same member, challenge, definition and seed give the same tag (it reveals nothing: it is a hash of the seed) */
    etag(tenantId: string, memberId: string, key: string, fileName?: string): string {
      const definition = definitionOf(key);
      const h = createHash('sha256')
        .update(seed(tenantId, memberId, key))
        .update(`|v${definition?.version ?? 0}|${fileName ?? 'zip'}`)
        .digest('hex')
        .slice(0, 32);
      return `"${h}"`;
    },

    /** the files as one ZIP, streamed (core/zip.ts) */
    zip(files: readonly GeneratedFile[]): Readable {
      return zipStream(
        files.map((f) => ({
          name: f.name,
          size: f.content.length,
          modified: new Date(Date.UTC(2024, 0, 1)), // fixed: the same bytes every time
          open: async () => Readable.from([f.content]),
        })),
      );
    },
  };
}
export type SeededEngine = ReturnType<typeof createSeededEngine>;
