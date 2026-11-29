/**
 * Our own extraction step (features 1 and 4 in one call): the finished conversation plus the dozen existing facts
 * closest to it go to an LLM with a short prompt; it answers in lines we apply to MEMORY.md (ADD / REPLACE n / DROP n),
 * so a changed fact replaces the old line instead of sitting beside it.
 */
import type { Msg } from './llm';

export const EXTRACT_SYSTEM = [
  "You keep a personal assistant's long-term memory about its user: short, durable facts and preferences that will still matter in a later conversation.",
  'Given a finished conversation and the related facts already saved, answer with lines only, one per change:',
  'ADD: <fact>          a new durable fact',
  'REPLACE <n>: <fact>  saved fact n is no longer true or is now more precise; <fact> replaces it',
  'DROP <n>             saved fact n is no longer true and nothing replaces it',
  'NONE                 nothing worth keeping',
  'Rules: one fact per line, under 140 characters, third person ("Rohan prefers ..."), with dates written out when they matter.',
  'Keep: who the user is, people they work with, accounts, tools, standing preferences and rules, projects and decisions.',
  'Skip: one-off requests and their answers, small talk, anything already saved, and secrets (passwords, keys, codes, card or account numbers).',
].join('\n');

export function extractMessages(conversation: { role: string; content: string }[], related: { n: number; text: string }[], userName: string): Msg[] {
  const convo = conversation.map((t) => (t.role === 'user' ? userName : 'Assistant') + ': ' + t.content).join('\n').slice(-12_000);
  const saved = related.length ? related.map((r) => r.n + '. ' + r.text).join('\n') : '(none)';
  return [
    { role: 'system', content: EXTRACT_SYSTEM },
    { role: 'user', content: '<saved_facts>\n' + saved + '\n</saved_facts>\n\n<conversation>\n' + convo + '\n</conversation>' },
  ];
}

export type Change = { op: 'ADD'; text: string } | { op: 'REPLACE'; n: number; text: string } | { op: 'DROP'; n: number };

export function parseChanges(reply: string): Change[] {
  const out: Change[] = [];
  for (const line of reply.split('\n').map((l) => l.trim().replace(/^[-*]\s+/, ''))) {
    let m: RegExpExecArray | null;
    if ((m = /^ADD:\s*(.+)$/i.exec(line))) out.push({ op: 'ADD', text: m[1]!.trim() });
    else if ((m = /^REPLACE\s+(\d+):\s*(.+)$/i.exec(line))) out.push({ op: 'REPLACE', n: +m[1]!, text: m[2]!.trim() });
    else if ((m = /^DROP\s+(\d+)/i.exec(line))) out.push({ op: 'DROP', n: +m[1]! });
  }
  return out;
}

/** clean-up (feature 4): the whole memory in, merges and drops out */
export const CLEANUP_SYSTEM = [
  "You tidy a personal assistant's long-term memory about its user. The facts are numbered and dated, oldest first; a later fact wins over an earlier one.",
  'Answer with lines only:',
  'MERGE <n>,<m>[,...]: <fact>   these facts say the same thing or one updates the other; <fact> replaces all of them',
  'DROP <n>                       fact n is contradicted by a later fact or is no longer true',
  'NONE                           nothing to change',
  'Change only what is clearly duplicated, superseded or contradicted. Keep the user\'s wording where you can.',
].join('\n');

export type CleanChange = { op: 'MERGE'; ns: number[]; text: string } | { op: 'DROP'; n: number };
export function parseCleanup(reply: string): CleanChange[] {
  const out: CleanChange[] = [];
  for (const line of reply.split('\n').map((l) => l.trim())) {
    let m: RegExpExecArray | null;
    if ((m = /^MERGE\s+([\d,\s]+):\s*(.+)$/i.exec(line))) out.push({ op: 'MERGE', ns: m[1]!.split(/[,\s]+/).filter(Boolean).map(Number), text: m[2]!.trim() });
    else if ((m = /^DROP\s+(\d+)/i.exec(line))) out.push({ op: 'DROP', n: +m[1]! });
  }
  return out;
}
