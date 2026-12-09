import type { Chunk } from './rag.chunker';

// A dependency-free BM25 retriever behind the Retriever interface: an embedding retriever can replace it without touching the callers.

export interface ScoredChunk {
  chunk: Chunk;
  score: number;
}
export interface Retriever {
  readonly size: number;
  search(query: string, k: number): ScoredChunk[];
}

const K1 = 1.5;
const B = 0.75;

export function tokenize(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize('NFKC')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

export function createBm25Retriever(chunks: Chunk[]): Retriever {
  const n = chunks.length;
  const tfs: Map<string, number>[] = [];
  const lens: number[] = [];
  const df = new Map<string, number>();
  for (const c of chunks) {
    const tf = new Map<string, number>();
    const toks = tokenize(c.text);
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    tfs.push(tf);
    lens.push(toks.length);
  }
  const avg = n === 0 ? 0 : lens.reduce((a, b) => a + b, 0) / n;
  return {
    size: n,
    search(query, k) {
      const terms = [...new Set(tokenize(query))];
      const scored: ScoredChunk[] = [];
      for (let i = 0; i < n; i++) {
        let score = 0;
        const tf = tfs[i] as Map<string, number>;
        for (const t of terms) {
          const f = tf.get(t);
          if (!f) continue;
          const d = df.get(t) ?? 0;
          const idf = Math.log(1 + (n - d + 0.5) / (d + 0.5));
          score +=
            (idf * (f * (K1 + 1))) / (f + K1 * (1 - B + (B * (lens[i] as number)) / (avg || 1)));
        }
        if (score > 0) scored.push({ chunk: chunks[i] as Chunk, score });
      }
      // best first; equal scores keep corpus order so a run is repeatable
      scored.sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index);
      return scored.slice(0, k);
    },
  };
}
