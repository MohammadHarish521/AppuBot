/**
 * The model picker's effort row (2026-11-30): a model with a choice of effort gets the bar, one step per level, the
 * chosen one marked; a model without one (Haiku 4.5) gets one plain line, never an empty bar.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';

const LEVELS = [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }];

describe('effort row', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  const { EffortFooter } = await import('./ModelPicker');
  const render = (efforts: typeof LEVELS, value = '') => renderToStaticMarkup(createElement(EffortFooter, { efforts, value, defaultEffort: 'medium', onPick: () => undefined }));

  it('draws the bar for a model with levels, at the chosen one', () => {
    const html = render(LEVELS, 'high');
    expect(html).toContain('role="slider"');
    expect(html).toContain('aria-valuenow="2"');
    expect(html).toContain('aria-valuetext="High"');
    expect(html).not.toContain('Set by the model');
  });

  it("shows a level the model doesn't offer on the model's default, not on the first stop", () => {
    const html = render(LEVELS, 'xhigh');
    expect(html).toContain('aria-valuenow="1"');
    expect(html).toContain('aria-valuetext="Medium"');
    expect(html).toContain('disabled=""');
  });

  it('says so in one plain line for a model without a choice of effort, with no bar', () => {
    for (const efforts of [[], [LEVELS[0]!]]) {
      const html = render(efforts);
      expect(html).toContain('Set by the model');
      expect(html).not.toContain('role="slider"');
      expect(html).not.toContain('Reset effort');
    }
  });
});
