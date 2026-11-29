/**
 * The same embedding with no native binary: onnxruntime-web's WebAssembly build run in Node, the tokenizer from
 * transformers.js (pure JS). This is the path for every platform onnxruntime-node has no binary for (Intel Macs), or
 * for all of them if one code path is preferred.
 *   pnpm tsx src/bench-wasm.ts [minilm|bge|e5]
 */
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import * as ort from 'onnxruntime-web';
import { AutoTokenizer } from '@huggingface/transformers';
import { CACHE, MODELS } from './embed';
import { FACTS } from './fixtures';

ort.env.wasm.numThreads = Number(process.env.WASM_THREADS ?? 1);

const key = process.argv[2] ?? 'minilm';
const m = MODELS[key]!;
const t0 = performance.now();
const tok = await AutoTokenizer.from_pretrained(m.id);
const session = await ort.InferenceSession.create(join(CACHE, m.id, 'onnx', 'model_quantized.onnx'), { executionProviders: ['wasm'] });
const loadMs = performance.now() - t0;

async function embed(texts: string[]): Promise<Float32Array[]> {
  const enc = tok(texts, { padding: true, truncation: true, max_length: 256 }) as Record<string, { data: BigInt64Array; dims: number[] }>;
  const feeds: Record<string, ort.Tensor> = {};
  for (const name of session.inputNames) {
    const t = enc[name] ?? { data: new BigInt64Array(enc.input_ids!.data.length), dims: enc.input_ids!.dims };
    feeds[name] = new ort.Tensor('int64', t.data, t.dims);
  }
  const out = (await session.run(feeds))[session.outputNames[0]!]!;
  const [b, s, d] = out.dims as [number, number, number];
  const h = out.data as Float32Array;
  const mask = enc.attention_mask!.data;
  const res: Float32Array[] = [];
  for (let i = 0; i < b; i++) {
    const v = new Float32Array(d);
    let n = 0;
    for (let j = 0; j < s; j++) {
      if (!mask[i * s + j]) continue;
      n++;
      for (let k = 0; k < d; k++) v[k]! += h[(i * s + j) * d + k]!;
    }
    let norm = 0;
    for (let k = 0; k < d; k++) { v[k]! /= n; norm += v[k]! * v[k]!; }
    norm = Math.sqrt(norm);
    for (let k = 0; k < d; k++) v[k]! /= norm;
    res.push(v);
  }
  return res;
}

await embed(['warm up']);
const firstMs = performance.now() - t0;
const single: number[] = [];
for (let i = 0; i < 50; i++) { const s = performance.now(); await embed([FACTS[i]!.text]); single.push(performance.now() - s); }
const texts = FACTS.slice(0, 100).map((f) => f.text);
const b0 = performance.now();
for (let i = 0; i < texts.length; i += 16) await embed(texts.slice(i, i + 16));
const batchMs = performance.now() - b0;
single.sort((a, b) => a - b);
console.log(JSON.stringify({ model: m.id, device: 'wasm (onnxruntime-web, threads ' + ort.env.wasm.numThreads + ')', runtime: process.versions.electron ? 'electron ' + process.versions.electron : 'node ' + process.versions.node, loadMs: Math.round(loadMs), coldFirstEmbedMs: Math.round(firstMs), singleMedianMs: +single[25]!.toFixed(1), batch100Ms: Math.round(batchMs), rssMB: Math.round(process.memoryUsage().rss / 1e6) }));
