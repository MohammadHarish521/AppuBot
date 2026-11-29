/**
 * Feature 1 and 4 through the LLM paths that need no agent session: the Messages API (a user's own key; the cloud
 * pass-through takes the same request) with Haiku and Sonnet, and a small local model (transformers.js, CPU).
 * The agent-session path (the bot's own Claude Code / Codex session) is measured by agent-session.sh.
 *   pnpm bench:extract [api] [local] [cleanup]
 */
import { performance } from 'node:perf_hooks';
import { Embedder, MODELS } from './embed';
import { CONVERSATIONS, FACTS, memoryMarkdown } from './fixtures';
import { MemoryIndex } from './index-store';
import { CALLS, anthropic, costOf, type Msg } from './llm';
import { CLEANUP_SYSTEM, extractMessages, parseChanges, parseCleanup } from './extract';

const want = new Set(process.argv.slice(2));
const all = want.size === 0;
const emb = new Embedder(MODELS.minilm!);
await emb.load();
const idx = new MemoryIndex(emb);
await idx.sync('kira', memoryMarkdown());

async function related(c: (typeof CONVERSATIONS)[number]) {
  const q = c.turns.filter((t) => t.role === 'user').map((t) => t.content).join(' ');
  const hits = await idx.search('kira', q, 12);
  return hits.map((h, i) => ({ n: i + 1, text: h.text }));
}

async function run(label: string, gen: (m: Msg[]) => Promise<string>) {
  for (const c of CONVERSATIONS) {
    const rel = await related(c);
    const before = CALLS.length;
    const t = performance.now();
    const reply = await gen(extractMessages(c.turns, rel, 'Rohan'));
    const ms = performance.now() - t;
    const calls = CALLS.slice(before);
    const changes = parseChanges(reply).map((x) => (x.op === 'ADD' ? 'ADD: ' + x.text : x.op === 'REPLACE' ? 'REPLACE "' + rel[x.n - 1]?.text + '" -> ' + x.text : 'DROP "' + rel[x.n - 1]?.text + '"'));
    console.log(JSON.stringify({ path: label, conversation: c.name, ms: Math.round(ms), inTokens: calls.reduce((n, x) => n + x.usage.input, 0), outTokens: calls.reduce((n, x) => n + x.usage.output, 0), usd: +calls.reduce((n, x) => n + costOf(x), 0).toFixed(5), changes, expected: c.expect, ...(changes.length ? {} : { raw: reply.slice(0, 400) }) }));
  }
}

if (all || want.has('api')) {
  await run('api claude-haiku-5-5', (m) => anthropic(m, { model: 'claude-haiku-5-5', maxTokens: 600 }));
  await run('api claude-sonnet-5-5', (m) => anthropic(m, { model: 'claude-sonnet-5-5', maxTokens: 600 }));
}

if (all || want.has('cleanup')) {
  const numbered = FACTS.map((f, i) => (i + 1) + '. [' + f.day + '] ' + f.text).join('\n');
  for (const model of ['claude-haiku-5-5', 'claude-sonnet-5-5']) {
    const before = CALLS.length;
    const t = performance.now();
    const reply = await anthropic([{ role: 'system', content: CLEANUP_SYSTEM }, { role: 'user', content: numbered }], { model, maxTokens: 2000 });
    const c = CALLS.slice(before);
    const changes = parseCleanup(reply).map((x) => (x.op === 'DROP' ? 'DROP "' + FACTS[x.n - 1]?.text + '"' : 'MERGE ' + x.ns.map((n) => '"' + FACTS[n - 1]?.text + '"').join(' + ') + ' -> ' + x.text));
    console.log(JSON.stringify({ path: 'cleanup ' + model, facts: FACTS.length, ms: Math.round(performance.now() - t), inTokens: c[0]!.usage.input, outTokens: c[0]!.usage.output, usd: +costOf(c[0]!).toFixed(5), changes }));
  }
  // the same without an LLM: pairs of facts whose embeddings are this close are candidates to show the user
  const rows = idx.db.prepare('SELECT text, vec FROM facts').all().map((r) => ({ text: String(r.text), v: new Float32Array((r.vec as Uint8Array).buffer.slice((r.vec as Uint8Array).byteOffset, (r.vec as Uint8Array).byteOffset + (r.vec as Uint8Array).byteLength)) }));
  const pairs: [number, string, string][] = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    let s = 0;
    for (let k = 0; k < rows[i]!.v.length; k++) s += rows[i]!.v[k]! * rows[j]!.v[k]!;
    if (s > 0.75) pairs.push([+s.toFixed(3), rows[i]!.text, rows[j]!.text]);
  }
  console.log(JSON.stringify({ path: 'cleanup embeddings only (cosine > 0.75)', pairs: pairs.sort((a, b) => b[0] - a[0]) }));
}

if (all || want.has('local')) {
  const { pipeline } = await import('@huggingface/transformers');
  for (const id of (process.env.LOCAL_MODELS ?? 'onnx-community/Qwen2.5-0.5B-Instruct,onnx-community/Qwen2.5-1.5B-Instruct').split(',')) {
    const t0 = performance.now();
    const gen = await pipeline('text-generation', id, { dtype: 'q4' });
    const loadMs = performance.now() - t0;
    await run('local ' + id + ' (q4, CPU; load ' + Math.round(loadMs) + ' ms)', async (m) => {
      const out = (await gen(m as never, { max_new_tokens: 200, do_sample: false } as never)) as { generated_text: { role: string; content: string }[] }[];
      return out[0]!.generated_text.at(-1)!.content;
    });
  }
}
