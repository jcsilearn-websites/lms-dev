import { retailSales } from './retail-sales';
import { socLogs } from './soc-logs';
import type { ChallengeDefinition } from './types';

// The code registry of seeded challenges (ADR 0034). A definition changes only with a bumped `version`. Part 4's security challenge of
// the kind "logs" is registered here with domain 'security'; the other security kinds (code review, flags) have their own content modules
// in ../security/ because their answers are not plain numbers or texts.
const ALL: readonly ChallengeDefinition[] = [retailSales, socLogs];
const BY_KEY = new Map(ALL.map((d) => [d.key, d]));

export const definitionOf = (key: string): ChallengeDefinition | undefined => BY_KEY.get(key);
export const definitions = (
  domain?: ChallengeDefinition['domain'],
): readonly ChallengeDefinition[] => (domain ? ALL.filter((d) => d.domain === domain) : ALL);
