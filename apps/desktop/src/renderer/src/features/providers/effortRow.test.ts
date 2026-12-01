/**
 * The model picker's options column: a model's effort levels with the one in use checked and its default marked, its
 * switches under them, and one plain line for a model with nothing to choose, never an empty list. The models are
 * Claude Code's as its catalog has them (protocol `agentModels`).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { ProviderDriverKind, ProviderInstanceId, agentModels, catalogProviderModels, pickSelections, type ServerProviderModel } from '@appubot/protocol';
import type { TraitsSelectionInput } from '@appubot/chat-core';

const CLAUDE = catalogProviderModels('claude-code', agentModels({ providerId: 'claude-code', rows: [] }));
const model = (slug: string): ServerProviderModel => CLAUDE.find((m) => m.slug === slug)!;

function traits(m: ServerProviderModel, pick: Parameters<typeof pickSelections>[1] = {}): TraitsSelectionInput {
  return { provider: ProviderDriverKind.make('claudeAgent'), instanceId: ProviderInstanceId.make('claude-code'), models: [m], model: m.slug, modelOptions: pickSelections(m.capabilities?.optionDescriptors, pick) };
}

describe('options column', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  const { OptionsColumn } = await import('./ModelPicker');
  const render = (t: TraitsSelectionInput | null) => renderToStaticMarkup(createElement(OptionsColumn, { traits: t, onSelect: () => undefined, onToggle: () => undefined, modelName: 'Sonnet 5.5' }));
  const levels = (html: string) => [...html.matchAll(/data-effort-level="([^"]+)"/g)].map((m) => m[1]);
  const checked = (html: string) => [...html.matchAll(/role="radio" aria-checked="true"[^>]*data-effort-level="([^"]+)"/g)].map((m) => m[1]);
  const switches = (html: string) => [...html.matchAll(/role="switch" aria-checked="(true|false)" aria-label="([^"]+)"/g)].map((m) => `${m[2]}:${m[1]}`);

  it('lists the levels of a model with a choice, the chosen one checked and the default marked', () => {
    const html = render(traits(model('claude-sonnet-5-5'), { effort: 'low' }));
    expect(html).toContain('role="radiogroup"');
    expect(levels(html)).toEqual(['Low', 'Medium', 'High', 'Extra High', 'Max']);
    expect(checked(html)).toEqual(['Low']);
    expect(html).toContain('Default');
    expect(html).toContain('Sonnet 5.5');
    expect(html).not.toContain('Set by the model');
  });

  it('gives each model its own levels and its own default', () => {
    expect(checked(render(traits(model('claude-opus-5-5'))))).toEqual(['Medium']);
    expect(checked(render(traits(model('claude-sonnet-5-5'))))).toEqual(['High']);
    expect(checked(render(traits(model('claude-opus-4-7'))))).toEqual(['Extra High']);
    expect(levels(render(traits(model('claude-opus-4-5'))))).toEqual(['Low', 'Medium', 'High', 'Max']);
  });

  it("shows a level the model doesn't offer on the model's default, not on the first", () => {
    expect(checked(render(traits(model('claude-opus-4-5'), { effort: 'xhigh' })))).toEqual(['High']);
    expect(checked(render(traits(model('claude-opus-4-5'), { effort: '' })))).toEqual(['High']);
  });

  it('never offers a level that is typed into the prompt', () => {
    expect(levels(render(traits(model('claude-opus-5-5'))))).not.toContain('Ultrathink');
  });

  it('gives a model whose only say over its reasoning is Thinking an On and an Off', () => {
    const html = render(traits(model('claude-haiku-4-5')));
    expect(html).toContain('Thinking');
    expect(levels(html)).toEqual(['On', 'Off']);
    expect(checked(html)).toEqual(['On']);
    expect(checked(render(traits(model('claude-haiku-4-5'), { modelOptions: [{ id: 'thinking', value: false }] })))).toEqual(['Off']);
    expect(html).not.toContain('Set by the model');
  });

  it("puts a model's switches under its levels, on or off as picked", () => {
    expect(switches(render(traits(model('claude-opus-5-5'))))).toEqual(['Fast mode:false', 'Ultracode:false']);
    expect(switches(render(traits(model('claude-opus-5-5'), { fast: true, modelOptions: [{ id: 'ultracode', value: true }] })))).toEqual(['Fast mode:true', 'Ultracode:true']);
    expect(switches(render(traits(model('claude-sonnet-5-5'))))).toEqual(['Ultracode:false']);
    expect(switches(render(traits(model('claude-opus-4-5'))))).toEqual(['Fast mode:false']);
    expect(switches(render(traits(model('claude-haiku-4-5'))))).toEqual([]);
  });

  it('says so in one plain line for a model with nothing to choose', () => {
    const html = render(traits({ slug: 'plain', name: 'Plain', isCustom: false, capabilities: { optionDescriptors: [] } }));
    expect(html).toContain('Set by the model');
    expect(html).not.toContain('role="radio"');
  });

  it('stays empty with no model to show, never claiming one is set by the model', () => {
    const html = render(null);
    expect(html).not.toContain('Set by the model');
    expect(html).not.toContain('role="radio"');
  });
});
