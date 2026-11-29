/**
 * Path (a), measured: automatic capture as a hidden turn in the bot's own agent session, the way AppuBot already asks
 * on leaving a thread (bots.ts renderMemorySavePrompt). A real Claude Code session plays the conversation's user turns,
 * then gets (1) today's save prompt with the whole memory, or (2) our REPLACE-format prompt with only the related
 * facts, and the last turn's time, tokens and cost are what one capture costs.
 *   CLAUDE_BIN=<path to claude> MODEL=claude-sonnet-5-5 npx tsx src/agent-session.ts
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { capMemory, MEMORY_LOAD_MAX } from '../../../packages/chat-core/src/memory';
import { CONVERSATIONS, memoryMarkdown } from './fixtures';
import { EXTRACT_SYSTEM } from './extract';
import { Embedder, MODELS } from './embed';
import { MemoryIndex } from './index-store';

const bin = process.env.CLAUDE_BIN ?? 'claude';
const model = process.env.MODEL ?? 'claude-sonnet-5-5';
const cwd = join(import.meta.dirname, '..', '.cache', 'bot');
mkdirSync(cwd, { recursive: true });
writeFileSync(join(cwd, 'CLAUDE.md'), '# Kira\nYou are Kira, a personal assistant bot for Rohan, running in AppuBot. Be brief.\n');

interface Result { session_id: string; duration_ms: number; total_cost_usd: number; result: string; usage: Record<string, number> }
function turn(prompt: string, session?: string): Result {
  const args = ['-p', prompt, '--output-format', 'json', '--model', model, '--tools', '', '--strict-mcp-config', ...(session ? ['--resume', session] : [])];
  return JSON.parse(execFileSync(bin, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 24 })) as Result;
}

const md = memoryMarkdown();
const savePrompt = '[This message is from AppuBot, not from the user. The user doesn\'t see it or your reply.]\n\nThe user has moved on from this thread to another one with you, Kira. Threads don\'t share their conversations: only your memory (MEMORY.md) carries over. Is there anything in this thread worth keeping for later? Durable facts about the user and how they like things done, their accounts, folders and the people they work with, ongoing projects and where they stand. Leave out what your memory already says, one-off details, and anything secret (passwords, keys, codes).\n\nReply with just the new facts, one per line starting with "- ", short, at most 8. If there\'s nothing new, reply with only: NONE\nDon\'t use any tools: AppuBot saves what you list.\n\nYour memory now:\n<memory>\n' + capMemory(md, MEMORY_LOAD_MAX).text + '\n</memory>';

const emb = new Embedder(MODELS.minilm!);
const idx = new MemoryIndex(emb);
await idx.sync('kira', md);

for (const c of CONVERSATIONS.filter((x) => x.name !== 'one-off')) {
  for (const variant of ['today: whole memory, new facts only', 'ours: related facts, ADD/REPLACE/DROP']) {
    let sid: string | undefined;
    for (const t of c.turns.filter((x) => x.role === 'user')) sid = turn(t.content, sid).session_id;
    let prompt = savePrompt;
    if (variant.startsWith('ours')) {
      const rel = await idx.search('kira', c.turns.filter((t) => t.role === 'user').map((t) => t.content).join(' '), 12);
      prompt = '[This message is from AppuBot, not from the user. The user doesn\'t see it or your reply. Don\'t use any tools.]\n\n' + EXTRACT_SYSTEM.replace('Given a finished conversation', 'Given this conversation') + '\n\n<saved_facts>\n' + rel.map((r, i) => (i + 1) + '. ' + r.text).join('\n') + '\n</saved_facts>';
    }
    const r = turn(prompt, sid);
    console.log(JSON.stringify({ conversation: c.name, variant, model, ms: r.duration_ms, usd: r.total_cost_usd, usage: { input: r.usage.input_tokens, cacheRead: r.usage.cache_read_input_tokens, cacheWrite: r.usage.cache_creation_input_tokens, output: r.usage.output_tokens }, reply: r.result }));
  }
}
