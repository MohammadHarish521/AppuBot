/**
 * Feature 2, measured: with a memory too long to load whole, which facts does a new thread's first prompt get?
 * "newest" is today's capMemory (head plus the newest lines); "relevant" is the local index (pinned plus the closest
 * to the thread's first message), at the same character budget. Score: share of the facts each first message needs
 * that made it in. Also recall@5 for a recall tool call, and the time to index and to search.
 *   pnpm bench:retrieval [minilm|bge|e5]
 */
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { capMemory, entryKey } from '../../../packages/chat-core/src/memory';
import { Embedder, MODELS } from './embed';
import { FACTS, QUERIES, QUERIES_HINGLISH, memoryMarkdown } from './fixtures';
import { MemoryIndex } from './index-store';

const keyOf = (text: string) => createHash('sha1').update(entryKey(text)).digest('hex').slice(0, 16);
const idByKey = new Map(FACTS.map((f) => [keyOf('- [' + f.day + '] ' + f.text), f.id]));
const md = memoryMarkdown();
const pct = (x: number) => Math.round(x * 100) + '%';

const which = process.argv.slice(2).filter((a) => a in MODELS);
for (const name of which.length ? which : Object.keys(MODELS)) {
  const emb = new Embedder(MODELS[name]!);
  await emb.load();
  const idx = new MemoryIndex(emb);
  const t0 = performance.now();
  const first = await idx.sync('kira', md);
  const indexMs = performance.now() - t0;
  const t1 = performance.now();
  const again = await idx.sync('kira', md);
  const resyncMs = performance.now() - t1;
  const rows: Record<string, unknown>[] = [];
  for (const budget of [2000, 4000, 6000]) {
    let newest = 0, relevant = 0, relevantNoKw = 0, total = 0;
    const capped = capMemory(md, budget).text;
    for (const { q, gold } of QUERIES) {
      total += gold.length;
      newest += gold.filter((g) => capped.includes(FACTS.find((f) => f.id === g)!.text)).length;
      const pick = new Set((await idx.preface('kira', q, budget)).keys.map((k) => idByKey.get(k)));
      relevant += gold.filter((g) => pick.has(g)).length;
    }
    rows.push({ budgetChars: budget, newestKept: pct(newest / total), relevantKept: pct(relevant / total) });
  }
  let r5 = 0, r5plain = 0, total = 0;
  const searchMs: number[] = [];
  for (const { q, gold } of QUERIES) {
    total += gold.length;
    const s = performance.now();
    const hits = (await idx.search('kira', q, 5)).map((h) => idByKey.get(h.key));
    searchMs.push(performance.now() - s);
    r5 += gold.filter((g) => hits.includes(g)).length;
    const plain = (await idx.search('kira', q, 5, { keyword: 0 })).map((h) => idByKey.get(h.key));
    r5plain += gold.filter((g) => plain.includes(g)).length;
  }
  searchMs.sort((a, b) => a - b);
  let h5 = 0, hTotal = 0;
  for (const { q, gold } of QUERIES_HINGLISH) {
    hTotal += gold.length;
    const hits = (await idx.search('kira', q, 5)).map((h) => idByKey.get(h.key));
    h5 += gold.filter((g) => hits.includes(g)).length;
  }
  console.log(JSON.stringify({ model: MODELS[name]!.id, hinglishRecallAt5: pct(h5 / hTotal), facts: FACTS.length, fileChars: md.length, indexAllMs: Math.round(indexMs), first, resyncUnchangedMs: +resyncMs.toFixed(1), resync: again, recallAt5: pct(r5 / total), recallAt5EmbeddingOnly: pct(r5plain / total), searchMedianMs: +searchMs[12]!.toFixed(1), preface: rows }));
}
