/**
 * The model picker's effort column: a model with a choice of effort gets a row per level, the one in use checked and
 * its default marked; a model without one (Haiku 4.5) gets one plain line, never an empty list.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';

const LEVELS = [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }];

describe('effort column', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  const { EffortColumn } = await import('./ModelPicker');
  const render = (efforts: typeof LEVELS | null, value = '', fast?: boolean) => renderToStaticMarkup(createElement(EffortColumn, {
    efforts, value, defaultEffort: 'medium', onPick: () => undefined, modelName: 'Sonnet 5.5',
    ...(fast === undefined ? {} : { fast: { on: fast, onToggle: () => undefined } }),
  }));
  const checked = (html: string) => [...html.matchAll(/aria-checked="true"[^>]*data-effort-level="([^"]+)"/g)].map((m) => m[1]);

  it('lists the levels of a model with a choice, the chosen one checked and the default marked', () => {
    const html = render(LEVELS, 'high');
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(3);
    expect(checked(html)).toEqual(['High']);
    expect(html).toContain('Default');
    expect(html).toContain('Sonnet 5.5');
    expect(html).not.toContain('Set by the model');
  });

  it("shows a level the model doesn't offer on the model's default, not on the first", () => {
    expect(checked(render(LEVELS, 'xhigh'))).toEqual(['Medium']);
    expect(checked(render(LEVELS, ''))).toEqual(['Medium']);
  });

  it('says so in one plain line for a model without a choice of effort, with no levels', () => {
    for (const efforts of [[], [LEVELS[0]!]]) {
      const html = render(efforts);
      expect(html).toContain('Set by the model');
      expect(html).not.toContain('role="radio"');
    }
  });

  it('stays empty with no model to show, never claiming one is set by the model', () => {
    const html = render(null);
    expect(html).not.toContain('Set by the model');
    expect(html).not.toContain('role="radio"');
  });

  it("puts fast mode's switch under the levels where it applies", () => {
    expect(render(LEVELS, 'low', true)).toMatch(/role="switch" aria-checked="true"/);
    expect(render(LEVELS, 'low')).not.toContain('role="switch"');
  });
});
