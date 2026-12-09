import type { Retriever, ScoredChunk } from './rag.bm25';

// hit@k over the gold questions. NO model is involved.

/** whitespace and case do not matter (a line break inside a chunk must not turn a hit into a miss) */
export const normalize = (s: string): string =>
  s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

export interface GoldQuestion {
  id: string;
  question: string;
  expectedSnippet: string;
  visible: boolean;
}
export interface QuestionOutcome {
  gold: GoldQuestion;
  hit: boolean;
  retrieved: ScoredChunk[];
}

export function isHit(retrieved: ScoredChunk[], snippet: string): boolean {
  const want = normalize(snippet);
  if (!want) return false;
  return retrieved.some((r) => normalize(r.chunk.text).includes(want));
}

export function evaluate(
  retriever: Retriever,
  gold: GoldQuestion[],
  topK: number,
): { hits: number; total: number; outcomes: QuestionOutcome[] } {
  const outcomes = gold.map((g) => {
    const retrieved = retriever.search(g.question, topK);
    return { gold: g, hit: isHit(retrieved, g.expectedSnippet), retrieved };
  });
  return { hits: outcomes.filter((o) => o.hit).length, total: gold.length, outcomes };
}

/** exact fraction comparison: a/b vs c/d by cross multiplication (no floating point). Positive when the first is better. */
export function compareFractions(
  a: { hits: number; of: number },
  b: { hits: number; of: number },
): number {
  return a.hits * b.of - b.hits * a.of;
}

export interface Lru<V> {
  get(key: string): V | undefined;
  set(key: string, value: V): void;
  readonly size: number;
}
export function createLru<V>(max: number): Lru<V> {
  const m = new Map<string, V>();
  return {
    get(key) {
      const v = m.get(key);
      if (v === undefined) return undefined;
      m.delete(key);
      m.set(key, v);
      return v;
    },
    set(key, value) {
      m.delete(key);
      m.set(key, value);
      if (m.size > max) m.delete(m.keys().next().value as string);
    },
    get size() {
      return m.size;
    },
  };
}
