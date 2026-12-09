// Evaluate on the largest allowed collection: 100 documents of 50,000 characters, 50 test questions (pure code path: chunk, index, search).
// The database part (three reads and one insert) is in test/query-budget.ailab.test.ts. Run: pnpm --filter @lms/backend run bench:ailab
import { performance } from 'node:perf_hooks';
import { createBm25Retriever } from '../src/modules/ailab/llm/rag.bm25';
import { chunkCorpus } from '../src/modules/ailab/llm/rag.chunker';
import { evaluate } from '../src/modules/ailab/llm/rag.eval';

const words = Array.from({ length: 4000 }, (_, i) => `w${(i * 7919) % 4000}x`);
let seed = 42;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const sentence = () =>
  `${Array.from({ length: 12 }, () => words[Math.floor(rnd() * words.length)]).join(' ')}.`;
const docs = Array.from({ length: 100 }, (_, i) => {
  let body = '';
  while (body.length < 50_000) body += `${sentence()} ${rnd() < 0.1 ? '\n\n' : ''}`;
  return { id: `d${i}`, title: `Doc ${i}`, body: body.slice(0, 50_000) };
});
const gold = Array.from({ length: 50 }, (_, i) => {
  const d = docs[(i * 2) % 100];
  const s = d?.body.split('. ')[5] ?? '';
  return { id: `g${i}`, question: s.slice(0, 80), expectedSnippet: s.slice(0, 40), visible: i < 4 };
});

for (const [chunkSize, overlap, topK] of [
  [200, 0, 1],
  [800, 50, 3],
  [1500, 300, 10],
] as const) {
  const t0 = performance.now();
  const chunks = chunkCorpus(docs, chunkSize, overlap);
  const t1 = performance.now();
  const retriever = createBm25Retriever(chunks);
  const t2 = performance.now();
  const r = evaluate(retriever, gold, topK);
  const t3 = performance.now();
  process.stdout.write(
    `chunk ${chunkSize}/${overlap} k=${topK}: ${chunks.length} chunks, chunk ${(t1 - t0).toFixed(0)} ms, index ${(t2 - t1).toFixed(0)} ms, ` +
      `50 questions ${(t3 - t2).toFixed(0)} ms, hits ${r.hits}/${r.total}\n`,
  );
}
