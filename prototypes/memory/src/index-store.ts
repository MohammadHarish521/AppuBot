/**
 * Our own small engine, no mem0: a search index beside MEMORY.md in Node's built-in SQLite (node:sqlite, which the
 * app already uses: no native dependency), vectors as BLOBs, searched by brute force (a bot has hundreds of facts,
 * not millions). MEMORY.md stays the truth: sync() reads the file and brings the index in line with it, embedding
 * only lines it hasn't seen (keyed by the line's text), dropping rows for lines that are gone.
 */
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { cleanEntry, entryKey } from '../../../packages/chat-core/src/memory';
import { cosine, type Embedder } from './embed';

const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');

export interface Entry { key: string; line: number; text: string; day: string; pinned: boolean; section: string }

const ENTRY = /^\s*(?:[-*+]|\d+[.)])\s+\S/;

/** MEMORY.md's facts: bullet lines, with the heading they sit under; a "## Pinned" section always loads */
export function parseMemory(md: string): Entry[] {
  let section = '';
  const out: Entry[] = [];
  md.split('\n').forEach((l, i) => {
    const h = /^\s*#{2,}\s*(.+)$/.exec(l);
    if (h) { section = h[1]!.trim(); return; }
    if (!ENTRY.test(l)) return;
    const text = cleanEntry(l);
    const day = /^\[(\d{4}-\d{2}-\d{2})\]/.exec(text)?.[1] ?? '';
    out.push({ key: createHash('sha1').update(entryKey(l)).digest('hex').slice(0, 16), line: i, text: text.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, ''), day, pinned: /^pinned$/i.test(section), section });
  });
  return out;
}

const toBlob = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
const fromBlob = (b: Uint8Array) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

/** words for the keyword half of the score */
const words = (s: string) => new Set(s.toLowerCase().normalize('NFKD').match(/[\p{L}\p{N}][\p{L}\p{N}'@.#-]*/gu)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? []);
const STOP = new Set('the and for are but not you your with from this that have has was were will can our out all any who what when where how why which into over about them they their there then than its it\'s let make get set send write draft show tell give book plan now new next last this month week today'.split(' '));

export class MemoryIndex {
  readonly db: DatabaseSync;
  constructor(readonly embedder: Embedder, path = ':memory:') {
    this.db = new sqlite.DatabaseSync(path);
    this.db.exec('CREATE TABLE IF NOT EXISTS facts (bot TEXT NOT NULL, key TEXT NOT NULL, text TEXT NOT NULL, day TEXT, pinned INTEGER NOT NULL, line INTEGER NOT NULL, model TEXT NOT NULL, vec BLOB NOT NULL, PRIMARY KEY (bot, key))');
  }

  /** brings the bot's rows in line with its MEMORY.md; returns how many lines were embedded and dropped */
  async sync(bot: string, md: string): Promise<{ embedded: number; dropped: number; kept: number }> {
    const entries = parseMemory(md);
    const have = new Map(this.db.prepare('SELECT key, model FROM facts WHERE bot = ?').all(bot).map((r) => [String(r.key), String(r.model)]));
    const want = new Set(entries.map((e) => e.key));
    const fresh = entries.filter((e) => have.get(e.key) !== this.embedder.model.id);
    const vecs = fresh.length ? await this.embedder.passages(fresh.map((e) => e.text)) : [];
    const put = this.db.prepare('INSERT OR REPLACE INTO facts (bot, key, text, day, pinned, line, model, vec) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const move = this.db.prepare('UPDATE facts SET line = ?, pinned = ? WHERE bot = ? AND key = ?');
    const del = this.db.prepare('DELETE FROM facts WHERE bot = ? AND key = ?');
    this.db.exec('BEGIN');
    fresh.forEach((e, i) => put.run(bot, e.key, e.text, e.day, e.pinned ? 1 : 0, e.line, this.embedder.model.id, toBlob(vecs[i]!)));
    for (const e of entries) if (!fresh.includes(e)) move.run(e.line, e.pinned ? 1 : 0, bot, e.key);
    let dropped = 0;
    for (const k of have.keys()) if (!want.has(k)) { del.run(bot, k); dropped++; }
    this.db.exec('COMMIT');
    return { embedded: fresh.length, dropped, kept: entries.length - fresh.length };
  }

  /** the facts closest to the query: cosine, plus a little for shared words (names, places) */
  async search(bot: string, query: string, k = 8, o: { keyword?: number } = {}): Promise<{ key: string; text: string; day: string; score: number; line: number; pinned: boolean }[]> {
    const q = await this.embedder.query(query);
    const qw = words(query);
    const kw = o.keyword ?? 0.15;
    const rows = this.db.prepare('SELECT key, text, day, pinned, line, vec FROM facts WHERE bot = ?').all(bot);
    return rows
      .map((r) => {
        const text = String(r.text);
        const fw = words(text);
        let shared = 0;
        for (const w of qw) if (fw.has(w)) shared++;
        return { key: String(r.key), text, day: String(r.day), line: Number(r.line), pinned: !!r.pinned, score: cosine(q, fromBlob(r.vec as Uint8Array)) + (qw.size ? kw * (shared / qw.size) : 0) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }

  /** what a new thread's first prompt carries: pinned facts, then the most relevant to its first message, to budget characters, in file order */
  async preface(bot: string, query: string, budget: number): Promise<{ keys: string[]; chars: number }> {
    const pinned = this.db.prepare('SELECT key, text, line FROM facts WHERE bot = ? AND pinned = 1 ORDER BY line').all(bot).map((r) => ({ key: String(r.key), text: String(r.text), line: Number(r.line) }));
    const picked = new Map<string, { text: string; line: number }>();
    let used = 0;
    for (const p of pinned) { if (used + p.text.length + 3 > budget) break; picked.set(p.key, p); used += p.text.length + 3; }
    for (const hit of await this.search(bot, query, 200)) {
      if (picked.has(hit.key)) continue;
      const cost = hit.text.length + 16;
      if (used + cost > budget) continue;
      picked.set(hit.key, hit);
      used += cost;
    }
    return { keys: [...picked.entries()].sort((a, b) => a[1].line - b[1].line).map(([k]) => k), chars: used };
  }
}
