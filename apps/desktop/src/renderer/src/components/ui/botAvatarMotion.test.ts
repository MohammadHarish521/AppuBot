import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOT_BLINK_MOODS, BOT_BLINK_ONCE, BOT_DOTS, BOT_EASE_CSS, BOT_GLANCE, BOT_MORPH, BOT_MOTION, BOT_POSES, type BotMood } from '@appubot/chat-core';
import { BOT_MOTION_CSS, botVariety } from './botAvatarMotion';

const rule = (selector: string) => {
  const at = BOT_MOTION_CSS.indexOf(`${selector}{`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return BOT_MOTION_CSS.slice(at + selector.length + 1, BOT_MOTION_CSS.indexOf('}', at));
};
const keyframes = (name: string) => {
  const at = BOT_MOTION_CSS.indexOf(`@keyframes ${name}{`);
  expect(at, name).toBeGreaterThanOrEqual(0);
  return BOT_MOTION_CSS.slice(at, BOT_MOTION_CSS.indexOf('}}', at) + 2);
};
const avatarCss = readFileSync(new URL('./botAvatar.css', import.meta.url), 'utf8');

describe('bot avatar motion CSS', () => {
  it('eases every mood to its pose with the measured curve, turning the solid head with animatable angles', () => {
    for (const [mood, p] of Object.entries(BOT_POSES) as [BotMood, (typeof BOT_POSES)[BotMood]][]) {
      expect(rule(`.ab-bot[data-mood='${mood}'] .ab-bot-tilt`)).toBe(`rotate:${p.rotate}deg`);
      expect(rule(`.ab-bot[data-mood='${mood}'] .ab-bot-turn`)).toBe(`--ab-yaw:${p.turn};--ab-pitch:${p.pitch}`);
      expect(rule(`.ab-bot[data-mood='${mood}'] .ab-bot-look`)).toBe(`translate:${p.gaze[0]}px ${p.gaze[1]}px`);
      expect(rule(`.ab-bot[data-mood='${mood}'] .ab-bot-eye`)).toBe(`scale:${p.eye[0]} ${p.eye[1]}`);
    }
    expect(rule('.ab-bot .ab-bot-turn')).toBe(`transition:--ab-yaw ${4 * BOT_MOTION.settle}ms ${BOT_EASE_CSS},--ab-pitch ${4 * BOT_MOTION.settle}ms ${BOT_EASE_CSS}`);
    expect(rule('.ab-bot .ab-bot-tilt')).toBe(`transition:rotate ${4 * BOT_MOTION.snap}ms ${BOT_EASE_CSS}`);
    expect(rule('.ab-bot .ab-bot-look')).toBe(`transition:translate ${4 * BOT_MOTION.settle}ms ${BOT_EASE_CSS}`);
    expect(avatarCss).toContain("@property --ab-yaw { syntax: '<number>'; inherits: true; initial-value: 0; }");
    expect(avatarCss).toContain("@property --ab-pitch { syntax: '<number>'; inherits: true; initial-value: 0; }");
  });

  it('turns and scales every whole-body motion round the middle of the avatar, so it stays centred where it sits', () => {
    expect(avatarCss).toContain('.ab-bot :is(.ab-bot-joy, .ab-bot-body, .ab-bot-tilt) { transform-origin: 50px calc(var(--ab-cy, 50) * 1px); }');
    expect(avatarCss).not.toMatch(/\.ab-bot-(joy|body|tilt)[^{]*\{[^}]*50% 100%/);
  });

  it('rests upright, facing you, eyes in the middle, with no loop: only a moment now and then', () => {
    expect(rule(".ab-bot[data-mood='rest'] .ab-bot-tilt")).toBe('rotate:0deg');
    expect(rule(".ab-bot[data-mood='rest'] .ab-bot-turn")).toBe('--ab-yaw:0;--ab-pitch:0');
    expect(rule(".ab-bot[data-mood='rest'] .ab-bot-look")).toBe('translate:0px 0px');
    const restLoops = BOT_MOTION_CSS.split('}').filter((r) => r.includes("[data-mood='rest']") && r.includes('animation:'));
    for (const r of restLoops) expect(r, r).toMatch(/\[data-moment='(blink|glance-l|glance-r)'\]/);
  });

  it('plays a moment once and only while it is asked for: a blink, or a glance either way', () => {
    expect(rule(".ab-bot[data-mood='rest'][data-moment='blink'] .ab-bot-gaze")).toBe(`animation:ab-bot-k-blink-once ${BOT_BLINK_ONCE.ms}ms linear both`);
    for (const side of ['l', 'r']) expect(rule(`.ab-bot[data-mood='rest'][data-moment='glance-${side}'] .ab-bot-ball`)).toBe(`animation:ab-bot-k-glance-${side}-face ${BOT_GLANCE[0]!.ms}ms linear both`);
    // glancing right turns the face the other way round from glancing left
    expect(keyframes('ab-bot-k-glance-r-face')).not.toBe(keyframes('ab-bot-k-glance-l-face').replace('glance-l', 'glance-r'));
    // at rest the face is flat, so the glance slides and narrows it round the body in 2D, right one way, left the other
    for (const side of ['l', 'r']) expect(rule(`.ab-bot[data-mood='rest'][data-moment='glance-${side}'] .ab-bot-flat`)).toBe(`animation:ab-bot-k-glance-${side}-flat ${BOT_GLANCE[0]!.ms}ms linear both`);
    const r = keyframes('ab-bot-k-glance-r-flat');
    expect(r).toMatch(/^@keyframes ab-bot-k-glance-r-flat\{0%\{translate:calc\(var\(--ab-fr\) \* 0px\) calc\(var\(--ab-fr\) \* 0px\);scale:1 1\}/);
    const peak = (k: string) => Math.max(...[...k.matchAll(/translate:calc\(var\(--ab-fr\) \* (-?[\d.]+)px\)/g)].map((m) => Math.abs(Number(m[1]))));
    expect(peak(r)).toBeCloseTo(Math.sin((16 * Math.PI) / 180) * Math.cos((5 * Math.PI) / 180), 2);
    expect(keyframes('ab-bot-k-glance-l-flat')).toMatch(/translate:calc\(var\(--ab-fr\) \* -0\.\d+px\)/);
  });

  it('swaps in the flat face when the head faces you and holds still, after it has eased back', () => {
    const resting = ".ab-bot:is([data-mood='rest'], [data-still]:is([data-mood='listening'], [data-mood='tool'], [data-mood='needs-you'])):not([data-look])";
    expect(avatarCss).toContain('.ab-bot-flat { position: absolute; inset: 0; width: 100px; height: 100px; display: block; visibility: hidden; }');
    expect(avatarCss).toContain(`${resting} .ab-bot-flat { visibility: visible; transition: visibility 0s 520ms; }`);
    expect(avatarCss).toContain(`${resting} .ab-bot-cut { display: none; transition: display 0s 520ms allow-discrete; }`);
    expect(520).toBeGreaterThan(4 * BOT_MOTION.settle);
  });

  it('blinks on its own only while listening, typing or needing you, each bot at its own point in the loop', () => {
    const moods = BOT_BLINK_MOODS.map((m) => `[data-mood='${m}']`).join(',');
    expect(rule(`.ab-bot:is(${moods}) .ab-bot-gaze`)).toMatch(/^animation:ab-bot-k-blink .*--ab-seed.* infinite$/);
    expect(BOT_MOTION_CSS.split('}').filter((r) => /\.ab-bot-gaze\{animation/.test(r))).toHaveLength(2);
  });

  it('runs every loop on transforms alone, so the compositor plays it off the main thread', () => {
    for (const block of BOT_MOTION_CSS.match(/@keyframes [^{]+\{(?:[^{}]*\{[^}]*\})*\}/g)!) {
      expect(block, block.slice(0, 60)).not.toMatch(/[{;]--ab-|clip-path|width|height|left|top/);
    }
    expect(keyframes('ab-bot-k-tool-turn-face')).toMatch(/rotate:0 1 0 0deg/);
  });

  it('collapses into the dots on the measured timeline, turning away first, and lights them left to right', () => {
    const dots = ".ab-bot:not([data-compact]):is([data-mood='thinking'],[data-mood='working'])";
    expect(rule(`${dots} .ab-bot-turn`)).toBe(`transition:--ab-yaw ${4 * BOT_MOTION.snap}ms ${BOT_EASE_CSS},--ab-pitch ${4 * BOT_MOTION.snap}ms ${BOT_EASE_CSS}`);
    expect(rule(`${dots} .ab-bot-morph`)).toBe(`scale:${BOT_DOTS.scale};transition:scale ${4 * BOT_MOTION.settle}ms ${BOT_EASE_CSS} ${BOT_MORPH.collapse}ms`);
    expect(rule(`${dots} .ab-bot-dots`)).toBe(`opacity:1;transition:opacity 0s ${BOT_MORPH.sides[0]}ms`);
    expect(rule(`${dots} .ab-bot-mid`)).toBe(`opacity:1;transition:opacity 0s ${BOT_MORPH.lit}ms`);
    const delays = [0, 1, 2].map((d) => Number(/ab-bot-k-dot-0 1380ms linear (-?\d+)ms/.exec(rule(`${dots} .ab-bot-dot-${d}`))![1]));
    expect(delays).toEqual([BOT_MORPH.lit - 920, BOT_MORPH.lit - 460, BOT_MORPH.lit]);
  });

  it('never turns into dots in a small place: it stays itself, its eyes as at rest, and ponders, turning its head', () => {
    const compact = ".ab-bot[data-compact]:is([data-mood='thinking'],[data-mood='working'])";
    expect(BOT_MOTION_CSS).not.toContain(`${compact} .ab-bot-morph`);
    expect(BOT_MOTION_CSS).not.toContain(`${compact} .ab-bot-shape`);
    expect(BOT_MOTION_CSS).not.toContain(`${compact} .ab-bot-dots`);
    expect(BOT_MOTION_CSS).not.toMatch(/\.ab-bot\[data-grow\] \.ab-bot-core/);
    expect(BOT_MOTION_CSS).toContain('.ab-bot:not([data-compact])[data-grow] .ab-bot-core{');
    expect(rule(`${compact} .ab-bot-turn`)).toBe('--ab-yaw:0;--ab-pitch:0');
    expect(BOT_MOTION_CSS).not.toMatch(new RegExp(`\\[data-compact\\][^{]*\\.ab-bot-(look|eye|pill)\\{[^}]*(opacity|fill|filter)`));
    // the head turns about, from each avatar's own point in the loop
    for (const layer of ['.ab-bot-ball', '.ab-bot-look']) expect(rule(`${compact} ${layer}`)).toMatch(/^animation:ab-bot-k-ponder-.*--ab-seed/);
  });

  it('turns toward the pointer only at rest, starts the tool routine from its beginning, and cheers when done', () => {
    const look = ".ab-bot[data-mood='rest'][data-look]";
    expect(rule(`${look} .ab-bot-turn`)).toBe('--ab-yaw:var(--ab-lyaw,0);--ab-pitch:var(--ab-lpitch,0)');
    expect(rule(`${look} .ab-bot-look`)).toBe('translate:calc(var(--ab-gx,0) * 1px) calc(var(--ab-gy,0) * 1px)');
    expect(rule(".ab-bot[data-mood='tool'] .ab-bot-body")).not.toContain('--ab-seed');
    expect(rule(".ab-bot[data-mood='tool'] .ab-bot-ball")).toMatch(/^animation:ab-bot-k-tool-turn-face /);
    for (const eye of ['eyeL', 'eyeR']) expect(rule(`.ab-bot[data-mood='tool'] .ab-bot-${eye}`)).toMatch(new RegExp(`^animation:ab-bot-k-tool-${eye}-scale calc\\(30500ms \\* var\\(--ab-tempo,1\\)\\) linear infinite$`));
    expect(rule(".ab-bot[data-mood='needs-you'] .ab-bot-body")).toContain('--ab-seed');
    expect(rule('.ab-bot[data-cheer] .ab-bot-joy')).toContain(`${BOT_MOTION.cheer}ms linear both`);
  });

  it('gives each bot its own tempo and way round, from its seed', () => {
    expect(botVariety(0.2)).toEqual({ '--ab-seed': 0.2, '--ab-sdir': -1, '--ab-tempo': expect.any(Number) });
    expect(botVariety(0.7)['--ab-sdir']).toBe(1);
    for (const s of [0, 0.13, 0.5, 0.99, 1]) {
      const t = botVariety(s)['--ab-tempo'];
      expect(t).toBeGreaterThanOrEqual(0.88);
      expect(t).toBeLessThanOrEqual(1.12);
    }
  });
});
