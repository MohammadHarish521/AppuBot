/**
 * Embedding cost: model size on disk, cold start (load from disk + first embed, in a fresh process), latency of one
 * short text and of a batch of 100 facts. Run it once to download, then again for the cold-start number:
 *   pnpm bench:embed [minilm|bge|e5]
 * Under Electron's own Node:  ELECTRON_RUN_AS_NODE=1 <electron> node_modules/tsx/dist/cli.mjs src/bench-embed.ts
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { CACHE, Embedder, MODELS } from './embed';
import { FACTS } from './fixtures';

function dirBytes(p: string): number {
  try {
    const st = statSync(p);
    if (!st.isDirectory()) return st.size;
    return readdirSync(p).reduce((n, f) => n + dirBytes(join(p, f)), 0);
  } catch { return 0; }
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

const which = process.argv.slice(2).filter((a) => a in MODELS);
for (const key of which.length ? which : Object.keys(MODELS)) {
  const m = MODELS[key]!;
  const e = new Embedder(m);
  const t0 = performance.now();
  await e.load();
  const loadMs = performance.now() - t0;
  await e.query('warm up');
  const firstMs = performance.now() - t0;
  const single: number[] = [];
  for (let i = 0; i < 50; i++) {
    const s = performance.now();
    await e.query(FACTS[i % FACTS.length]!.text);
    single.push(performance.now() - s);
  }
  const texts = FACTS.slice(0, 100).map((f) => f.text);
  const b0 = performance.now();
  await e.passages(texts);
  const batchMs = performance.now() - b0;
  const rss = process.memoryUsage().rss;
  console.log(JSON.stringify({
    model: m.id, dtype: m.dtype, device: process.env.EMBED_DEVICE ?? 'cpu (onnxruntime-node)', runtime: process.versions.electron ? `electron ${process.versions.electron} (node ${process.versions.node})` : `node ${process.versions.node}`, arch: process.arch,
    diskMB: +(dirBytes(join(CACHE, m.id)) / 1e6).toFixed(1),
    loadMs: Math.round(loadMs), coldFirstEmbedMs: Math.round(firstMs),
    singleMedianMs: +median(single).toFixed(1), batch100Ms: Math.round(batchMs), perFactInBatchMs: +(batchMs / texts.length).toFixed(1),
    rssMB: Math.round(rss / 1e6),
  }));
}
