import { retailSales } from './retail-sales';
import type { ChallengeDefinition } from './types';

// The code registry of seeded challenges (ADR 0034). A definition changes only with a bumped `version`. Part 4 registers its security
// challenges here with domain 'security'.
const ALL: readonly ChallengeDefinition[] = [retailSales];
const BY_KEY = new Map(ALL.map((d) => [d.key, d]));

export const definitionOf = (key: string): ChallengeDefinition | undefined => BY_KEY.get(key);
export const definitions = (
  domain?: ChallengeDefinition['domain'],
): readonly ChallengeDefinition[] => (domain ? ALL.filter((d) => d.domain === domain) : ALL);
