/**
 * The avatar's markup (botSolid.ts): the body flat in one colour, the face cut to it where chat-core's botFace puts it,
 * the smile for AppuBot itself, a picture drawn round with no face, and drawing a moved face into the same paths.
 */
import { describe, expect, it } from 'vitest';
import { BOT_FACE_REST, botAvatarLook, botBoxPath, botFace, botFaceGeo } from '@appubot/chat-core';
import { botSolidHtml } from './botSolid';

describe('the avatar markup', () => {
  it('wears one face on every figure: the visor, an eye on each side and its smile, cut to the body', () => {
    for (const shape of ['circle', 'drop', 'hex', 'triangle'] as const) {
      const look = botAvatarLook(shape, '#FF7A1F');
      const html = botSolidHtml({ look, middle: 50, id: 'c1' });
      expect(html.match(/class="ab-bot-visor"/g), shape).toHaveLength(1);
      expect(html.match(/class="ab-bot-eye"/g), shape).toHaveLength(2);
      expect(html.match(/class="ab-bot-smile"/g), shape).toHaveLength(2);
      expect(html).toContain('<clipPath id="c1">');
      expect(html).toContain('clip-path="url(#c1)"');
      // facing you, the flat drawing
      expect(html).toContain('d="' + botBoxPath(botFace(botFaceGeo(look), BOT_FACE_REST).visor) + '"');
      expect(html).not.toContain('<img');
      expect(html).not.toMatch(/preserve-3d|perspective|rotateY/);
    }
  });

  it('closes the eyes in a smile for AppuBot itself', () => {
    const look = botAvatarLook('circle', '#FF7A1F');
    const html = botSolidHtml({ look, middle: 50, id: 'c', pose: { ...BOT_FACE_REST, happy: 1 } });
    expect(html.match(/class="ab-bot-eye"[^>]*opacity="0"/g)).toHaveLength(2);
    expect(html.match(/class="ab-bot-smile"[^>]*opacity="1"/g)).toHaveLength(2);
  });

  it('draws a picture round, with no face over it', () => {
    const html = botSolidHtml({ look: botAvatarLook('circle', '#FF7A1F'), middle: 50, id: 'c', photo: 'data:image/jpeg;base64,AAAA"x' });
    expect(html).toContain('<span class="ab-bot-photo"><img src="data:image/jpeg;base64,AAAA&#34;x"');
    expect(html).not.toContain('ab-bot-visor');
    expect(html).not.toContain('ab-bot-eye');
  });
});
