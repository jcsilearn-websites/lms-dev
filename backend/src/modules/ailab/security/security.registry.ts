import type { SecurityKind } from '../../../contracts';
import { definitionOf } from '../seeded/registry';
import { SOC_KEY } from '../seeded/soc-logs';
import { CODE_REVIEW_KEY, CODE_REVIEW_VERSION } from './code-review';
import { FLAGS_KEY, FLAGS_VERSION } from './flags';

// The registry of Security Lab challenges (ADR 0035): the content of each lives in code; the college holds only a row (title, brief, status,
// cap). Part 4 level 5 adds the kind 'phishing'.
export interface SecurityDefinition {
  key: string;
  kind: SecurityKind;
  title: string;
  brief: string;
  version: number;
}

const socDef = definitionOf(SOC_KEY);

export const SECURITY_DEFINITIONS: readonly SecurityDefinition[] = [
  {
    key: SOC_KEY,
    kind: 'logs',
    title: socDef?.title ?? 'SOC Log Analysis',
    brief: socDef?.brief ?? '',
    version: socDef?.version ?? 1,
  },
  {
    key: CODE_REVIEW_KEY,
    kind: 'code_review',
    title: 'Secure Code Review',
    brief:
      'Five short code snippets, shown as text only (nothing is run). For each one: tick the line or lines that hold the flaw, choose the class of flaw, and choose the best fix. Each part scores on its own.',
    version: CODE_REVIEW_VERSION,
  },
  {
    key: FLAGS_KEY,
    kind: 'flags',
    title: 'Capture the Flag (offline)',
    brief:
      'Four puzzles, each solved on your own computer from a file you download. Every file holds YOUR flag, written JCS{...}; your classmates have different ones. Enter a flag below its puzzle. Ten wrong guesses on a puzzle lock it for fifteen minutes.',
    version: FLAGS_VERSION,
  },
];

export const securityDefinitionOf = (key: string): SecurityDefinition | undefined =>
  SECURITY_DEFINITIONS.find((d) => d.key === key);
