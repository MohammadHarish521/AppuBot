/**
 * A bot's memory: `MEMORY.md` in its folder, what it keeps across its threads (each thread is its own agent session
 * and starts without the others' conversation). The bot adds to it with `remember` (one dated line each), changes or
 * drops entries with `update_memory` / `forget`, finds entries with `recall`, and the user edits it in the bot editor.
 * A new session's first prompt carries it (`memoryPreface`): whole while it fits `MEMORY_LOAD_MAX` characters, else its
 * top, the entries under a "## Pinned" heading, the ones a search found closest to the thread's first message
 * (`pickMemory`) and the newest, so it works the same for every agent (Claude Code, Codex, …) and editing it never
 * restarts a running session. The file is the only truth: the search index beside it (desktop `memoryIndex.ts`) is
 * rebuilt from it.
 *
 * Pure text in, text out: the Mac does the file I/O (BotsService), the apps show the numbers.
 */
import { MEMORY_LOAD_MAX } from '@appubot/protocol';
import { bytes } from './format';

/** How much of the memory a new thread's first prompt carries (characters): the head and the newest lines (the protocol's). */
export { MEMORY_LOAD_MAX };
export const MEMORY_FILE = 'MEMORY.md';
/** The longest single entry `remember` / `update_memory` takes (characters): memories are short facts. */
export const MEMORY_ENTRY_MAX = 500;
/** Of `MEMORY_LOAD_MAX`, at most this much goes to the lines at the top (the title, notes the user pinned there). */
const HEAD_MAX = 2_000;
/** The heading whose entries every new thread gets, however long the memory is (`## Pinned`). */
export const PINNED_HEADING = 'Pinned';
/** When the memory is cut by relevance, this many of its newest entries still come along (what's going on now). */
const NEWEST_KEPT = 8;

const INTRO = 'Durable facts and preferences learned while working with the user.';

/** A fresh memory file (a new bot's, or one cleared in the bot editor). */
export function memoryTemplate(botName: string): string {
  return `# Memory - ${botName}\n\n${INTRO}\n\n`;
}

/** Nothing in it but headings, blank lines and the template's intro line. */
export function memoryIsEmpty(memory: string): boolean {
  return memory.split('\n').every((l) => {
    const t = l.trim();
    return !t || t.startsWith('#') || t === INTRO;
  });
}

/** Lines that hold a fact (`- …`, `* …`, `1. …`), not headings or blank lines. */
const isEntry = (line: string): boolean => /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(line);
const isHeading = (line: string): boolean => /^\s*#/.test(line);
const headingText = (line: string): string => line.replace(/^\s*#+\s*/, '').trim();

/** One fact of the memory: its line number in the file, the line, its words (no bullet, no date) and whether it's pinned. */
export interface MemoryFact { index: number; line: string; text: string; day: string | null; pinned: boolean }

/** The memory's facts in file order; `pinned` for those under a "Pinned" heading (any level, up to the next heading). */
export function memoryFacts(memory: string): MemoryFact[] {
  let pinned = false;
  const out: MemoryFact[] = [];
  memory.split('\n').forEach((line, index) => {
    if (isHeading(line)) { pinned = headingText(line).toLowerCase() === PINNED_HEADING.toLowerCase(); return; }
    if (!isEntry(line)) return;
    const clean = cleanEntry(line);
    const day = /^\[(\d{4}-\d{2}-\d{2})\]/.exec(clean)?.[1] ?? null;
    out.push({ index, line, text: clean.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, ''), day, pinned });
  });
  return out;
}

const STOP_WORDS = new Set('a an and are as at be but by can do does for from had has have how i in into is it its me my no not of on or our so than that the their them then there they this to too was we were what when where which who why will with you your'.split(' '));
/** The words a keyword search compares: lower case, letters and digits, no short or common words. */
export function searchWords(s: string): Set<string> {
  return new Set((s.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}][\p{L}\p{N}@#'.-]*/gu) ?? []).map((w) => w.replace(/[.'-]+$/, '')).filter((w) => w.length > 1 && !STOP_WORDS.has(w)));
}

/**
 * The facts sharing the most words with `query`, best first (newer first on a tie): `recall` while the search model
 * isn't there yet. Facts sharing no word are left out.
 */
export function keywordRecall(memory: string, query: string, limit = 8): MemoryFact[] {
  const q = searchWords(query);
  if (!q.size) return [];
  return memoryFacts(memory)
    .map((f) => { const w = searchWords(f.text); let n = 0; for (const x of q) if (w.has(x)) n++; return { f, n }; })
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || b.f.index - a.f.index)
    .slice(0, limit)
    .map((x) => x.f);
}

/** One line, collapsed whitespace, no leading bullet. */
export function cleanEntry(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/^(?:[-*+]|\d+[.)])\s+/, '').trim();
}

/** What a line says, for spotting repeats: no bullet, no `[date]`, case and punctuation at the ends ignored. */
export function entryKey(line: string): string {
  return cleanEntry(line).replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, '').toLowerCase().replace(/[\s.!;,]+$/, '').trim();
}

/** A memory entry as `remember` writes it: `- [YYYY-MM-DD] text`. */
export function memoryEntry(text: string, day: string): string {
  return `- [${day}] ${cleanEntry(text)}`;
}

const withNewline = (s: string): string => (s && !s.endsWith('\n') ? `${s}\n` : s);

/** Adds an entry at the end (newest last), unless the memory already says the same thing. */
export function appendMemory(memory: string, text: string, day: string): { memory: string; added: boolean; entry: string } {
  const entry = memoryEntry(text, day);
  const key = entryKey(entry);
  if (memory.split('\n').some((l) => l.trim() && !isHeading(l) && entryKey(l) === key)) return { memory, added: false, entry };
  return { memory: `${withNewline(memory)}${entry}\n`, added: true, entry };
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** The lines (not headings) that contain `find`, ignoring case and runs of spaces. */
export function findInMemory(memory: string, find: string): { index: number; line: string }[] {
  const needle = norm(find);
  if (!needle) return [];
  return memory.split('\n').flatMap((line, index) => (line.trim() && !isHeading(line) && norm(line).includes(needle) ? [{ index, line }] : []));
}

export type MemoryEdit =
  | { ok: true; memory: string; removed: string[]; added?: string }
  | { ok: false; reason: 'none' | 'many'; matches: string[] };

/**
 * Replaces the one line that contains `find` with a new dated entry (`text`), or removes it when `text` is empty.
 * Fails when no line or more than one line matches (the caller says which, so the bot can be more precise).
 */
export function replaceInMemory(memory: string, find: string, text: string, day: string): MemoryEdit {
  const hits = findInMemory(memory, find);
  if (hits.length !== 1) return { ok: false, reason: hits.length ? 'many' : 'none', matches: hits.map((h) => h.line.trim()) };
  const lines = memory.split('\n');
  const hit = hits[0]!;
  const next = cleanEntry(text);
  if (!next) {
    lines.splice(hit.index, 1);
    return { ok: true, memory: lines.join('\n'), removed: [hit.line.trim()] };
  }
  // keep the line's own indent, so an entry nested under another stays there
  const indent = /^\s*/.exec(hit.line)?.[0] ?? '';
  const added = memoryEntry(next, day);
  lines[hit.index] = `${indent}${added}`;
  return { ok: true, memory: lines.join('\n'), removed: [hit.line.trim()], added };
}

/** Removes every line (not headings) that contains `text`. */
export function forgetInMemory(memory: string, text: string): { memory: string; removed: string[] } {
  const hits = findInMemory(memory, text);
  if (!hits.length) return { memory, removed: [] };
  const drop = new Set(hits.map((h) => h.index));
  return { memory: memory.split('\n').filter((_, i) => !drop.has(i)).join('\n'), removed: hits.map((h) => h.line.trim()) };
}

/**
 * The memory cut to `max` characters for a new session: the lines at the top until the first entry (its title and
 * anything the user pinned there, up to a sixth of it) and then as many of the last lines as fit, the newest
 * entries being at the end. `omitted` counts the lines left out in between.
 */
export function capMemory(memory: string, max = MEMORY_LOAD_MAX): { text: string; omitted: number } {
  const text = memory.trim();
  if (text.length <= max) return { text, omitted: 0 };
  const lines = text.split('\n');
  const headMax = Math.min(HEAD_MAX, Math.floor(max / 6));
  const head: string[] = [];
  let used = 0;
  let i = 0;
  for (; i < lines.length && !isEntry(lines[i]!); i++) {
    const cost = lines[i]!.length + 1;
    if (used + cost > headMax) break;
    head.push(lines[i]!);
    used += cost;
  }
  const marker = (n: number) => `[… ${n} older line${n === 1 ? '' : 's'} left out: read_memory shows all of it …]`;
  const room = max - used - marker(lines.length).length - 2;
  const tail: string[] = [];
  let tailUsed = 0;
  for (let j = lines.length - 1; j >= i; j--) {
    const line = lines[j]!.length > room ? `${lines[j]!.slice(0, Math.max(0, room - 2))}…` : lines[j]!;
    const cost = line.length + 1;
    if (tailUsed + cost > room) break;
    tail.unshift(line);
    tailUsed += cost;
  }
  const omitted = lines.length - head.length - tail.length;
  return { text: [...head, marker(omitted), ...tail].join('\n'), omitted };
}

/**
 * The memory cut to `max` characters by relevance: its top (as `capMemory` keeps it), then the entries under the Pinned
 * heading, the ones `relevant` names (line numbers, best first), the newest `NEWEST_KEPT`, and more of `relevant` while
 * there's room, each kept only if it fits. They stay in the file's order, under their headings, with one marker for
 * what was left out. A memory that fits comes back whole, as `capMemory` gives it. `omitted` counts entries left out.
 */
export function pickMemory(memory: string, relevant: number[], max = MEMORY_LOAD_MAX): { text: string; omitted: number } {
  if (memory.trim().length <= max) return capMemory(memory, max);
  const lines = memory.split('\n');
  const facts = memoryFacts(memory);
  const headMax = Math.min(HEAD_MAX, Math.floor(max / 6));
  const head: number[] = [];
  let used = 0;
  // the title and what's under it, up to the first entry or the first heading after the title
  for (let i = 0; i < lines.length && !isEntry(lines[i]!) && !(i > 0 && isHeading(lines[i]!)); i++) {
    const cost = lines[i]!.length + 1;
    if (used + cost > headMax) break;
    head.push(i);
    used += cost;
  }
  const headSet = new Set(head);
  const byIndex = new Map(facts.map((f) => [f.index, f]));
  const marker = (n: number) => `[… ${n} other entr${n === 1 ? 'y' : 'ies'} left out here: recall finds them, read_memory shows all of it …]`;
  let room = max - used - marker(facts.length).length - 2;
  const chosen = new Set<number>();
  const take = (i: number): void => {
    if (chosen.has(i) || headSet.has(i) || !byIndex.has(i)) return;
    const cost = lines[i]!.length + 1;
    if (cost > room) return;
    chosen.add(i);
    room -= cost;
  };
  for (const f of facts) if (f.pinned && room > max / 2) take(f.index);
  const firstRelevant = relevant.slice(0, 12);
  for (const i of firstRelevant) take(i);
  for (const f of facts.slice(-NEWEST_KEPT).reverse()) take(f.index);
  for (const i of relevant.slice(firstRelevant.length)) take(i);
  // the headings the chosen entries sit under (a heading's own cost is small; it comes out of what's left)
  const out: string[] = head.map((i) => lines[i]!);
  const omitted = facts.length - [...chosen].length - facts.filter((f) => headSet.has(f.index)).length;
  if (omitted > 0) out.push(marker(omitted));
  let heading: number | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (headSet.has(i)) continue;
    if (isHeading(lines[i]!)) { heading = i; continue; }
    if (!chosen.has(i)) continue;
    if (heading !== null) { out.push('', lines[heading]!); heading = null; }
    out.push(lines[i]!);
  }
  return { text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), omitted: Math.max(0, omitted) };
}

/**
 * What a fresh agent session's first prompt opens with: the bot's memory, so a new thread knows what earlier ones
 * learned. Whole while it fits; longer, cut by relevance to the thread's first message when a search gave `relevant`
 * (`pickMemory`), else to its top and newest lines (`capMemory`). Null when the memory holds nothing yet.
 */
export function memoryPreface(memory: string, o: { botName: string; max?: number; relevant?: number[] }): string | null {
  if (memoryIsEmpty(memory)) return null;
  const { text, omitted } = o.relevant ? pickMemory(memory, o.relevant, o.max) : capMemory(memory, o.max);
  const cut = !omitted ? ''
    : o.relevant ? ` It is long, so only its pinned entries, the ones closest to this thread's first message and the newest are here: ${omitted} other entr${omitted === 1 ? 'y is' : 'ies are'} left out (recall searches them, read_memory shows all of it).`
    : ` It is long, so ${omitted} older line${omitted === 1 ? ' is' : 's are'} left out here (recall searches them, read_memory shows all of it).`;
  return [
    '<memory>',
    `This is ${o.botName}'s memory (MEMORY.md in your folder): what you learned about the user and their work in earlier threads. This thread starts fresh, without those conversations, so rely on it, and look things up with recall when the user mentions something it doesn't show. Keep it current with remember, update_memory and forget.${cut}`,
    '',
    text,
    '</memory>',
  ].join('\n');
}

/**
 * Facts in a reply to AppuBot's "anything to remember?" turn (see the desktop's `renderMemorySavePrompt`): its
 * bulleted lines, cleaned, at most `max`; none when it said NONE or listed nothing.
 */
export function parseMemoryFacts(reply: string, max = 8): string[] {
  if (/^\s*none\.?\s*$/i.test(reply)) return [];
  return reply
    .split('\n')
    .filter(isEntry)
    .map(cleanEntry)
    .filter((t) => t && t.length <= MEMORY_ENTRY_MAX && !/^none\.?$/i.test(t))
    .slice(0, max);
}

/** What the bot editors and memory panels say about a bot's memory: its facts, its size, whether it all loads. */
export interface MemoryStats {
  empty: boolean;
  /** bullet lines (`- …`, `* …`, `1. …`): one fact each */
  entries: number;
  size: string;
  /** longer than a new thread's first prompt carries: only the part closest to the thread's first message loads */
  overCap: boolean;
}

export function memoryStats(memory: string): MemoryStats {
  return {
    empty: memoryIsEmpty(memory),
    entries: memory.split('\n').filter((l) => /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(l)).length,
    size: bytes(new TextEncoder().encode(memory).length),
    overCap: memory.trim().length > MEMORY_LOAD_MAX,
  };
}

/** "12 KB", for the cap note */
export const MEMORY_CAP_LABEL = `${Math.round(MEMORY_LOAD_MAX / 1000)} KB`;

/** "3 entries · 1.2 KB", with the cap note once the memory is longer than a new chat loads */
export function memoryStatsLine(st: MemoryStats): string {
  if (st.empty) return '';
  return `${st.entries} entr${st.entries === 1 ? 'y' : 'ies'} · ${st.size}${st.overCap ? ` · a new chat loads the ${MEMORY_CAP_LABEL} closest to it` : ''}`;
}
