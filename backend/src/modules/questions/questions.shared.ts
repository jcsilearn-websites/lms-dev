import { randomBytes } from 'node:crypto';
import type { ErrorDetail } from '../../core/errors';
import { normalizeRichText } from '../content';

// The stored shape of a question version and the two helpers both builders use (questions.keys.ts and questions.parts.ts).

export type Doc = { type: 'doc'; content?: unknown[] };
export interface Part {
  id: string;
  text: Doc;
}
export interface Presentation {
  stem: Doc;
  options?: Part[];
  images?: { fileId: string; alt: string }[];
  maxWords?: number;
  /** matching: the right-hand side */
  targets?: Part[];
  blanks?: { id: string; label: string }[];
  items?: { id: string; kind: 'choice' | 'blank' | 'text'; prompt: Doc; options?: Part[] }[];
  audio?: { fileId: string };
  /** listening: plays allowed per attempt (absent = no limit) and the transcript, ONLY when the learner may see it */
  maxPlays?: number;
  transcript?: string;
  /** writing / speaking with a rubric: what the learner is judged on */
  criteria?: {
    id: string;
    title: string;
    description?: string;
    levels: { id: string; title: string; description?: string; points: number }[];
  }[];
  maxSeconds?: number;
}
export type AnswerKey = {
  correct?: string[];
  partial?: boolean;
  value?: number;
  tolerance?: number;
  mode?: string;
  accepted?: string[];
  explanation?: Doc;
  pairs?: Record<string, string>;
  order?: string[];
  blanks?: Record<string, string[]>;
  items?: Record<string, { correct?: string[]; accepted?: string[] }>;
  ignoreCase?: boolean;
  collapseSpace?: boolean;
  /** listening: a transcript the learner is NOT shown while answering */
  transcript?: string;
  rubric?: { rubricId: string; versionId: string; criteria: NonNullable<Presentation['criteria']> };
};

/**
 * A fresh option id: 12 random hex characters. NEVER the position or the authoring order of the option (a learner who
 * sees the ids must learn nothing from them); an option kept through an edit keeps its id (that is what lets a regrade
 * re-score past attempts against a corrected key), a new option gets a new random one.
 */
export const randomOptionId = (): string => randomBytes(6).toString('hex');

export function rich(input: unknown, path: string, problems: ErrorDetail[]): Doc | null {
  const r = normalizeRichText(input);
  if (r.ok) return r.doc as Doc;
  for (const p of r.problems.slice(0, 3))
    problems.push({ path: `${path}${p.path ? `.${p.path}` : ''}`, message: p.message });
  return null;
}
