/**
 * The LLM calls an extraction makes, with their tokens and time. anthropic() is the Messages API (a user's own key,
 * or the cloud pass-through, which takes the same request); every call is logged in CALLS for the benches' sums.
 */
import { performance } from 'node:perf_hooks';

export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number }
export interface Call { backend: string; model: string; ms: number; usage: Usage }
export const CALLS: Call[] = [];

/** USD per million tokens (input, output, cache read, cache write): the rates this account is billed at */
export const PRICE: Record<string, [number, number, number, number]> = {
  'claude-haiku-5-5': [0.10, 0.50, 0.01, 0.125],
  'claude-sonnet-5-5': [2, 10, 0.10, 2.5],
};
export const costOf = (c: Call) => {
  const p = PRICE[c.model];
  if (!p) return 0;
  return (c.usage.input * p[0] + c.usage.output * p[1] + c.usage.cacheRead * p[2] + c.usage.cacheWrite * p[3]) / 1e6;
};

export type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

export async function anthropic(messages: Msg[], o: { model?: string; maxTokens?: number; cache?: boolean } = {}): Promise<string> {
  const model = o.model ?? 'claude-haiku-5-5';
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const rest = messages.filter((m) => m.role !== 'system');
  const body = {
    model,
    max_tokens: o.maxTokens ?? 1500,
    // a short structured answer: no hidden reasoning eating the output budget
    thinking: { type: model.startsWith('claude-sonnet-5') || model.startsWith('claude-opus-5') ? 'between_tools' : 'disabled' },
    ...(system ? { system: [{ type: 'text', text: system, ...(o.cache ? { cache_control: { type: 'ephemeral' } } : {}) }] } : {}),
    messages: rest.map((m, i) => ({ role: m.role, content: [{ type: 'text', text: m.content, ...(o.cache && i === rest.length - 2 ? { cache_control: { type: 'ephemeral' } } : {}) }] })),
  };
  const t = performance.now();
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
  });
  const j = (await r.json()) as { content?: { type: string; text?: string }[]; usage?: Record<string, number>; error?: { message: string } };
  if (!r.ok) throw new Error('anthropic ' + r.status + ': ' + (j.error?.message ?? ''));
  const u = j.usage ?? {};
  CALLS.push({ backend: 'anthropic', model, ms: performance.now() - t, usage: { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 } });
  return (j.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('');
}
