/**
 * sqlite-vec as a loadable extension in Node's own SQLite (no better-sqlite3), and the brute-force scan it would
 * replace, at sizes a bot's memory could reach.
 */
import { performance } from 'node:perf_hooks';
import { getLoadablePath } from 'sqlite-vec';
const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const db = new sqlite.DatabaseSync(':memory:', { allowExtension: true });
let vec = 'not loaded';
try { db.loadExtension(getLoadablePath()); vec = String(db.prepare('select vec_version() v').get()!.v); } catch (e) { vec = 'failed: ' + (e as Error).message; }
const out: Record<string, unknown> = { runtime: process.versions.electron ? 'electron ' + process.versions.electron : 'node ' + process.versions.node, sqliteVec: vec };
const d = 384;
for (const n of [500, 5000, 50000]) {
  const rows = Array.from({ length: n }, () => { const v = new Float32Array(d); for (let i = 0; i < d; i++) v[i] = Math.random() - 0.5; return v; });
  const q = rows[0]!;
  const t = performance.now();
  let best = -2;
  for (const r of rows) { let s = 0; for (let i = 0; i < d; i++) s += q[i]! * r[i]!; if (s > best) best = s; }
  out['bruteForce' + n + 'Ms'] = +(performance.now() - t).toFixed(1);
}
console.log(JSON.stringify(out));
