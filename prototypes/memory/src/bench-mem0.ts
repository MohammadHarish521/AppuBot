/**
 * mem0's open-source Memory (mem0ai/oss) run fully on this computer: its SQLite vector store and history store on
 * disk, the local embedder in-process (handed in through its "langchain" embedder slot, which only calls
 * embedQuery/embedDocuments), and the LLM swapped for ours so every call is counted. Telemetry off.
 * Every outgoing fetch is logged, to show nothing but the LLM call leaves the machine.
 *   pnpm bench:mem0
 */
process.env.MEM0_TELEMETRY = 'false';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Embedder, MODELS } from './embed';
import { FACTS, QUERIES, CONVERSATIONS } from './fixtures';
import { CALLS, anthropic, costOf, type Msg } from './llm';

const hosts: string[] = [];
const net = await import('node:net');
const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (this: import('node:net').Socket, ...args: unknown[]) {
  const o = args[0] as { host?: string; path?: string } | number;
  if (typeof o === 'object' && o && o.host) hosts.push('socket:' + o.host);
  return (realConnect as (...a: unknown[]) => import('node:net').Socket).apply(this, args);
} as typeof realConnect;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  hosts.push(new URL(input instanceof Request ? input.url : String(input)).host);
  return realFetch(input, init);
}) as typeof fetch;

const dir = join(import.meta.dirname, '..', '.cache', 'mem0');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const hadMem0Home = existsSync(join(homedir(), '.mem0'));

const t0 = performance.now();
const { Memory } = await import('mem0ai/oss');
const importMs = performance.now() - t0;

const emb = new Embedder(MODELS[process.env.MODEL ?? 'minilm']!);
await emb.load();
const embedderShim = {
  embedQuery: async (t: string) => Array.from(await emb.query(t)),
  embedDocuments: async (ts: string[]) => (await emb.passages(ts)).map((v) => Array.from(v)),
};

const memory = new Memory({
  embedder: { provider: 'langchain', config: { model: embedderShim } },
  vectorStore: { provider: 'memory', config: { collectionName: 'kira', dimension: emb.model.dims, dbPath: join(dir, 'vector_store.db') } },
  historyStore: { provider: 'sqlite', config: { historyDbPath: join(dir, 'history.db') } },
  llm: { provider: 'openai', config: { apiKey: 'unused', model: 'unused' } },
} as never);
let llmCalls = 0;
(memory as unknown as { llm: unknown }).llm = {
  generateResponse: async (messages: Msg[]) => { llmCalls++; return anthropic(messages, { model: process.env.LLM_MODEL ?? 'claude-haiku-5-5', maxTokens: 2000 }); },
};

const scope = { userId: 'rohan', agentId: 'kira' };
const s0 = performance.now();
for (const f of FACTS) await memory.add([{ role: 'user', content: f.text }], { ...scope, infer: false, metadata: { day: f.day, id: f.id } });
const seedMs = performance.now() - s0;

let r5 = 0, total = 0;
const searchMs: number[] = [];
for (const { q, gold } of QUERIES) {
  total += gold.length;
  const s = performance.now();
  const res = (await memory.search(q, { filters: { user_id: 'rohan', agent_id: 'kira' }, topK: 5, limit: 5 } as never)) as { results: { memory: string; metadata?: { id?: string } }[] };
  searchMs.push(performance.now() - s);
  const ids = res.results.slice(0, 5).map((r) => r.metadata?.id ?? FACTS.find((f) => f.text === r.memory)?.id);
  r5 += gold.filter((g) => ids.includes(g)).length;
}
searchMs.sort((a, b) => a - b);

const adds: Record<string, unknown>[] = [];
for (const c of CONVERSATIONS) {
  const before = CALLS.length;
  const s = performance.now();
  const res = (await memory.add(c.turns, scope)) as { results: { memory: string; metadata?: { event?: string }; event?: string }[] };
  const calls = CALLS.slice(before);
  adds.push({
    conversation: c.name, ms: Math.round(performance.now() - s), llmCalls: calls.length,
    tokens: calls.reduce((n, x) => n + x.usage.input + x.usage.output, 0), usd: +calls.reduce((n, x) => n + costOf(x), 0).toFixed(5),
    saved: res.results.map((r) => (r.event ?? r.metadata?.event ?? '') + ': ' + r.memory),
    expected: c.expect,
  });
}
const all = (await memory.getAll({ filters: { user_id: 'rohan', agent_id: 'kira' }, limit: 1000 } as never)) as { results: { memory: string }[] };
const stale = all.results.filter((r) => /no eggs|intermittent fasting|Google Meet/i.test(r.memory)).map((r) => r.memory);
console.log(JSON.stringify({
  runtime: process.versions.electron ? 'electron ' + process.versions.electron : 'node ' + process.versions.node,
  importMs: Math.round(importMs), seed120NoLlmMs: Math.round(seedMs), recallAt5: Math.round((r5 / total) * 100) + '%', searchMedianMs: +searchMs[12]!.toFixed(1),
  adds, totalAfter: all.results.length, staleStillThere: stale,
  hostsContacted: [...new Set(hosts)], createdHomeMem0: !hadMem0Home && existsSync(join(homedir(), '.mem0')),
}, null, 1));
