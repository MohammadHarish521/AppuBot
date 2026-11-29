/**
 * The avatar as a solid (botSolid.ts): each figure's volume, its outline as it turns (a ball stays round, a slab edge-on
 * is as thin as it is deep, facing you it is the flat drawing), and the markup: the visor in slices on the face's curve,
 * an eye on each side, the smile for AppuBot itself, and a picture drawn round with no face.
 */
import { describe, expect, it } from 'vitest';
import { BOT_FACE, botAvatarLook } from '@appubot/chat-core';
import { VOLUMES, botOutline, botSolidHtml, botVolume } from './botSolid';

describe('the solid', () => {
  it('makes the round bot a ball, the soft shapes and characters pebbles, the rest slabs', () => {
    expect(botVolume('circle')).toBe('ball');
    for (const s of ['squircle', 'egg', 'drop', 'bear', 'ghost', 'cloud', 'pill'] as const) expect(botVolume(s), s).toBe('pebble');
    for (const s of ['square', 'hex', 'triangle', 'heart'] as const) expect(botVolume(s), s).toBe('slab');
    expect(botVolume({ body: 'M10 10L90 10L90 90Z', face: { x: 50, y: 50, s: 1 } })).toBe('pebble');
  });

  it('turns its outline like a volume: the flat drawing facing you, a ball always round, a slab edge-on its depth', () => {
    for (const v of ['ball', 'pebble', 'slab'] as const) expect(botOutline(v, 0, 0), v).toEqual([1, 1]);
    for (const a of [15, 40, 90, 135]) expect(botOutline('ball', a, a).map((x) => +x.toFixed(6))).toEqual([1, 1]);
    expect(botOutline('slab', 90, 0)[0]).toBeCloseTo(VOLUMES.slab.dw);
    expect(botOutline('pebble', 90, 0)[0]).toBeCloseTo(VOLUMES.pebble.dw);
    // part way round a slab shows its front foreshortened plus its side, so it never gets thinner than edge-on
    const [w] = botOutline('slab', 45, 0);
    expect(w).toBeGreaterThan(VOLUMES.slab.dw);
    expect(w).toBeLessThan(1.1);
    expect(botOutline('slab', 0, 90)[1]).toBeCloseTo(VOLUMES.slab.dw);
  });

  it('wears one face on every figure: the visor in slices, an eye on each side', () => {
    for (const shape of ['circle', 'drop', 'hex', 'triangle'] as const) {
      const look = botAvatarLook(shape, '#FF7A1F');
      const html = botSolidHtml({ look, figure: shape, middle: 50 });
      const solid = html.slice(0, html.indexOf('class="ab-bot-flat"'));
      expect(solid.match(/class="ab-bot-visor"/g), shape).toHaveLength(14);
      expect(solid.match(/ab-bot-eye ab-bot-eye[LR]/g), shape).toHaveLength(2);
      expect(html).toContain(`data-vol="${botVolume(shape)}"`);
      // and flat, facing you: the visor once, the same two eyes, where the 3D face projects them
      const flat = html.slice(html.indexOf('class="ab-bot-flat"'));
      expect(flat.match(/class="ab-bot-visor"/g), shape).toHaveLength(1);
      expect(flat.match(/class="ab-bot-fe"/g), shape).toHaveLength(2);
      const vw = Number(/class="ab-bot-visor" style="left:[\d.]+px;top:[\d.]+px;width:([\d.]+)px/.exec(flat)![1]);
      expect(vw).toBeLessThanOrEqual(look.visor.w);
      expect(vw).toBeGreaterThan(look.visor.w * 0.85);
      expect(html).not.toContain('<img');
      // the visor and eyes keep the face's proportions, scaled to the figure's spot
      const k = look.visor.w / BOT_FACE.visor.w;
      expect(look.visor.h / k).toBeCloseTo(BOT_FACE.visor.h, 5);
      expect(look.eyes[0]!.h / k).toBeCloseTo(BOT_FACE.eye.h, 5);
    }
  });

  it('closes the eyes in a smile for AppuBot itself', () => {
    const look = botAvatarLook('circle', '#FF7A1F');
    const html = botSolidHtml({ look, figure: 'circle', middle: 50, happy: true });
    // on the 3D face and the flat one
    expect(html.match(/class="ab-bot-smile"/g)).toHaveLength(4);
    expect(html).not.toContain('ab-bot-pill');
  });

  it('draws a picture round, with no face over it', () => {
    const html = botSolidHtml({ look: botAvatarLook('circle', '#FF7A1F'), figure: 'circle', middle: 50, photo: 'data:image/jpeg;base64,AAAA"x' });
    expect(html).toContain('<span class="ab-bot-photo"><img src="data:image/jpeg;base64,AAAA&#34;x"');
    expect(html).not.toContain('ab-bot-visor');
    expect(html).not.toContain('ab-bot-eye');
  });
});
