// The agent cursor's avatar is the app's solid: each eye in its own gaze, a picture character's photo round, and never
// the chief's badge (only the sidebar's bot list wears it).
import { describe, expect, it } from 'vitest';
import { CHIEF_BADGE } from '@appubot/chat-core';
import { cursorLook } from './agentCursorPage';

describe("the agent cursor's avatar", () => {
  it('wears no chief badge', () => {
    const look = cursorLook({ figure: 'circle', color: '#FF7A1F', seed: 0.3 });
    expect(look.html).not.toContain(CHIEF_BADGE.gold);
    expect(look.key).not.toMatch(/chief/);
  });

  it('wraps each eye in its own gaze, and draws a photo with no face', () => {
    const look = cursorLook({ figure: 'drop', color: '#FF7A1F', seed: 0.3 });
    expect(look.html).toContain('class="ab-bot-stage"');
    // the 3D face's eyes and the flat face's
    expect(look.html.match(/class="cb-gaze"/g)).toHaveLength(4);
    expect(look.vars['--ab-tempo']).toBeGreaterThan(0);
    const photo = cursorLook({ figure: 'circle', color: '#FF7A1F', seed: 0.3, photo: 'data:image/jpeg;base64,AAAA' });
    expect(photo.html).toContain('<img src="data:image/jpeg;base64,AAAA"');
    expect(photo.html).not.toContain('cb-gaze');
    expect(photo.key).toMatch(/photo/);
  });
});
