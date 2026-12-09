import type { Rng } from './prng';

// The shared seeded-challenge engine (ADR 0034). A definition lives in CODE (the registry); the database holds only the college's
// challenge row (title, brief, status, cap). Part 4's Security Lab uses the same types with domain 'security'.

export interface GeneratedFile {
  name: string;
  contentType: string;
  content: Buffer;
}

export type Params = Record<string, string>;

/** how an answer is compared: numbers by exact decimal arithmetic, text case-insensitive and whitespace-collapsed */
export interface Tolerance {
  /** relative, in parts per thousand (5 = 0.5 %) */
  relPermille: number;
  /** absolute, as a decimal string ('0.01') */
  abs: string;
}

export interface QuestionSpec {
  id: string;
  kind: 'number' | 'text';
  tolerance: Tolerance;
  /** the text for ONE member: the named month or category come from the member's seed, the data-issue rules are stated exactly */
  text(params: Params): string;
}

export interface ChallengeDefinition {
  key: string;
  /** raised on ANY change of the generator, the questions or the answer key (the golden-hash test says so) */
  version: number;
  domain: 'data' | 'security';
  title: string;
  /** the default brief of a new college challenge */
  brief: string;
  generate(rng: Rng): { files: GeneratedFile[]; params: Params };
  /** the names of the generated files (the same for every member), so a page can list them without generating */
  fileNames: readonly string[];
  questions: readonly QuestionSpec[];
  /** question id -> the expected value, computed from the generated files as the learner sees them (never sent to a learner) */
  answerKey(files: readonly GeneratedFile[], params: Params): Record<string, string>;
  /** a short reference DAX measure per question, shown only after a perfect attempt; static text, never an expected value */
  hints: readonly { questionId: string; text: string }[];
}
