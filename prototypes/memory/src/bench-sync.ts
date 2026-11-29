/**
 * MEMORY.md stays the truth: an existing file indexes as it is (migration), a hand edit re-embeds only the lines it
 * touched, and a deleted line leaves the index. "## Pinned" marks what every new thread gets.
 */
import { performance } from 'node:perf_hooks';
import { Embedder, MODELS } from './embed';
import { memoryMarkdown } from './fixtures';
import { MemoryIndex, parseMemory } from './index-store';

const emb = new Embedder(MODELS[process.env.MODEL ?? 'e5']!);
await emb.load();
const idx = new MemoryIndex(emb);
const md = memoryMarkdown();
let t = performance.now();
const migrate = await idx.sync('kira', md);
const migrateMs = performance.now() - t;
const edited = md
  .replace('- [2026-02-15] Is vegetarian; no eggs.', '- [2026-11-29] Is vegetarian and eats eggs.')
  .replace('- [2026-09-05] Uses Arc browser.\n', '')
  .replace('Durable facts and preferences learned while working with the user.\n', 'Durable facts and preferences learned while working with the user.\n\n## Pinned\n\n- Rohan Mehra, founder and CEO of Kiranakart; replies short, no emojis.\n\n## Facts\n');
t = performance.now();
const edit = await idx.sync('kira', edited);
const editMs = performance.now() - t;
const pinned = parseMemory(edited).filter((e) => e.pinned).map((e) => e.text);
const pre = await idx.preface('kira', 'What should I eat at the team dinner?', 1500);
const rows = new Map(idx.db.prepare('SELECT key, text FROM facts').all().map((r) => [String(r.key), String(r.text)]));
console.log(JSON.stringify({ model: emb.model.id, migrate, migrateMs: Math.round(migrateMs), edit, editMs: Math.round(editMs), pinned, prefaceFor: 'What should I eat at the team dinner?', preface: pre.keys.map((k) => rows.get(k)) }, null, 1));
