/**
 * The bot avatar's motion as CSS, from chat-core's state machine (botMotion.ts): every mood's pose, eased with the
 * measured first-order curve (BOT_MOTION.snap/settle, BOT_EASE_CSS); the collapse into the three dots and the growing
 * back (BOT_MORPH, BOT_DOTS, BOT_DOT_LOOP), or in small places (data-compact) pondering instead (BOT_COMPACT_LOOPS); the
 * moods' loops (BOT_LOOPS, and BOT_SOLID_LOOPS in place of the flat drawing's), each bot's own way round (--ab-sdir) and
 * at its own tempo (--ab-tempo); resting moments (data-moment, BotAvatar.tsx starts them: BOT_GLANCE, BOT_BLINK_ONCE) and
 * the blinks while it works (BOT_BLINK); the happy cheer (BOT_CHEER); and
 * looking at the pointer (BotAvatar.tsx sets data-look, --ab-lyaw/--ab-lpitch the head's turn and nod from botGaze,
 * --ab-gx/--ab-gy where the eyes look and --ab-lr the lean). The drawing is a solid (botSolid.ts): a pose turns its head
 * by --ab-yaw and --ab-pitch, and a loop's turn (turnFrames) keys the face's rotation and the outline's size directly,
 * so every loop is transforms alone and runs on the compositor, off the main thread. The flat drawing's layers (head,
 * face, deepL, deepR) have no rules here.
 * botAvatar.css holds the rest (layers' origins, the solid, the press, still and reduced motion). Used by the app's
 * BotAvatar.tsx (injected once into the document) and by the agent cursor's overlay page in the main process (as text),
 * so both bots move alike. Pure TS on purpose: tsconfig.node.json includes it.
 */
import {
  BOT_BLINK, BOT_BLINK_MOODS, BOT_BLINK_ONCE, BOT_CHEER, BOT_COMPACT_LOOPS, BOT_DOT_LOOP, BOT_DOTS, BOT_EASE_CSS, BOT_GLANCE, BOT_LOOPS, BOT_LOOPS_FROM_START, BOT_MORPH, BOT_MOTION as M, BOT_POSES, BOT_SOLID_LOOPS,
  sampleTrack, type BotLayer, type BotMood, type BotTrack, type MotionEase, type MotionValue,
} from '@appubot/chat-core';
import { VOLUMES, botOutline, type BotVolume } from './botSolid';

/** The custom properties botAvatar.css and the overlay page use (the overlay puts them on :root). */
export const BOT_MOTION_VARS: Readonly<Record<`--ab-${string}`, string | number>> = {
  '--ab-sweep': `${M.sweep}ms`, '--ab-boing': `${M.boing}ms`,
};

/**
 * Each bot's own variety, from its seed (chat-core motionSeed, 0..1): which way round its loops go (--ab-sdir: half the
 * bots glance and spin to the left first) and their tempo (--ab-tempo, 0.88..1.12), on top of where in each loop it
 * starts (--ab-seed). So a row of bots never moves in step or alike.
 */
export function botVariety(seed: number): Record<'--ab-seed' | '--ab-sdir' | '--ab-tempo', number> {
  const s = Math.min(1, Math.max(0, seed));
  return { '--ab-seed': s, '--ab-sdir': s < 0.5 ? -1 : 1, '--ab-tempo': +(0.88 + 0.24 * ((s * 7.31) % 1)).toFixed(3) };
}

/** CSS curves matching chat-core's motionEase. */
const EASE: Record<MotionEase, string> = {
  inOut: 'cubic-bezier(.37,0,.63,1)', in: 'cubic-bezier(.32,0,.67,0)', out: 'cubic-bezier(.33,1,.68,1)', linear: 'linear',
};

/** The flat drawing's layers: the solid turns its head with the angles instead. */
const FLAT: readonly BotLayer[] = ['head', 'face', 'deepL', 'deepR'];

const n = (v: number) => String(+v.toFixed(3));
const pair = (v: MotionValue): readonly [number, number] => (typeof v === 'number' ? [v, v] : v);
const one = (v: MotionValue): number => (typeof v === 'number' ? v : v[0]);
const ms = (v: number) => n(v) + 'ms';

function decl(t: BotTrack, v: MotionValue): string {
  switch (t.prop) {
    case 'translate': { const [x, y] = pair(v); return 'translate:' + n(x) + 'px ' + n(y) + 'px'; }
    case 'scale': { const [x, y] = pair(v); return 'scale:' + n(x) + ' ' + n(y); }
    case 'rotate': return 'rotate:' + n(one(v)) + 'deg';
    case 'opacity': return 'opacity:' + n(one(v));
    case 'yaw': return '--ab-yaw:' + n(one(v));
    case 'pitch': return '--ab-pitch:' + n(one(v));
    case 'idleYaw': return '--ab-idle:' + n(one(v));
    case 'idlePitch': return '--ab-inod:' + n(one(v));
  }
}

function keyframes(name: string, t: BotTrack): string {
  const body = t.keys.map(([at, v, e]) => n((at / t.ms) * 100) + '%{' + decl(t, v) + ';animation-timing-function:' + EASE[e ?? t.ease ?? 'inOut'] + '}');
  return '@keyframes ' + name + '{' + body.join('') + '}';
}

/** Loops run at the avatar's tempo and start at its own point in each (--ab-seed × the track's length) or, from the
 *  start, from their beginning; one-shots run once, as measured. */
const run = (name: string, t: BotTrack, loop: boolean, fromStart = false) => {
  if (!loop) return name + ' ' + t.ms + 'ms linear both';
  const len = 'calc(' + t.ms + 'ms * var(--ab-tempo,1))';
  return fromStart ? name + ' ' + len + ' linear infinite' : name + ' ' + len + ' linear calc(var(--ab-seed,0) * -' + t.ms + 'ms) infinite';
};

const SNAP = ms(4 * M.snap) + ' ' + BOT_EASE_CSS;
const SETTLE = ms(4 * M.settle) + ' ' + BOT_EASE_CSS;
const is = (moods: readonly BotMood[]) => '.ab-bot:is(' + moods.map((m) => "[data-mood='" + m + "']").join(',') + ')';
const DOTS = (Object.keys(BOT_POSES) as BotMood[]).filter((m) => BOT_POSES[m].form === 'dots');

/** Each mood's pose, eased to: the head's lean, its turn and nod, where the eyes look, each eye's shape, round eyes. */
function poses(): string[] {
  const rules = [
    '.ab-bot .ab-bot-tilt{transition:rotate ' + SNAP + '}',
    '.ab-bot .ab-bot-look{transition:translate ' + SETTLE + '}',
    '.ab-bot .ab-bot-turn{transition:--ab-yaw ' + SETTLE + ',--ab-pitch ' + SETTLE + '}',
    '.ab-bot .ab-bot-eye{transition:scale ' + SNAP + '}',
    '.ab-bot .ab-bot-pill{ry:calc(var(--ab-rx,0) * 1px)}',
  ];
  for (const [mood, p] of Object.entries(BOT_POSES)) {
    const at = ".ab-bot[data-mood='" + mood + "']";
    rules.push(at + ' .ab-bot-tilt{rotate:' + n(p.rotate) + 'deg}');
    rules.push(at + ' .ab-bot-turn{--ab-yaw:' + n(p.turn) + ';--ab-pitch:' + n(p.pitch) + '}');
    rules.push(at + ' .ab-bot-look{translate:' + n(p.gaze[0]) + 'px ' + n(p.gaze[1]) + 'px}');
    rules.push(at + ' .ab-bot-eye{scale:' + n(p.eye[0]) + ' ' + n(p.eye[1]) + '}');
    if (p.face === 'round') rules.push(at + ' .ab-bot-pill{ry:calc(var(--ab-ry,0) * 1px)}');
  }
  // the pointer near a resting avatar: the head turns and nods toward it, the eyes follow it, the body leans a little
  const look = ".ab-bot[data-mood='rest'][data-look]";
  rules.push(look + ' .ab-bot-tilt{rotate:calc(var(--ab-lr,0) * 1deg)}');
  rules.push(look + ' .ab-bot-turn{--ab-yaw:var(--ab-lyaw,0);--ab-pitch:var(--ab-lpitch,0)}');
  rules.push(look + ' .ab-bot-look{translate:calc(var(--ab-gx,0) * 1px) calc(var(--ab-gy,0) * 1px)}');
  // happy eyes: the pill flattens away and the ^ unfolds in its place, and back (each half 2τ: the reference's swap took 190 ms)
  const happy = ".ab-bot[data-mood='happy']";
  const half = ms(2 * M.snap);
  const HALF = half + ' ' + BOT_EASE_CSS;
  rules.push('.ab-bot .ab-bot-arc{scale:1 .2;opacity:0;transition:scale ' + HALF + ',opacity 0s ' + half + '}');
  rules.push('.ab-bot .ab-bot-pill{transition:ry ' + SNAP + ',scale ' + HALF + ' ' + half + ',opacity 0s ' + half + '}');
  rules.push(happy + ' .ab-bot-pill{scale:1 .2;opacity:0;transition:ry ' + SNAP + ',scale ' + HALF + ',opacity 0s ' + half + '}');
  rules.push(happy + ' .ab-bot-arc{scale:1;opacity:1;transition:scale ' + HALF + ' ' + half + ',opacity 0s ' + half + '}');
  return rules;
}

/**
 * Thinking: the face turns away, the body shrinks into the middle dot and gives way to a plain dot, the side dots grow
 * in, then they light up left to right. Growing back (data-grow, set for the handoff by BotAvatar.tsx): the side
 * dots go, the dot grows into the body and gives way to it. In small places (data-compact) the bot stays itself, its
 * eyes as they are at rest, and ponders (chat-core BOT_COMPACT_LOOPS): its head turns to look up to one side, then the other.
 */
function morph(frames: string[]): string[] {
  const at = is(DOTS).replace('.ab-bot:is', '.ab-bot:not([data-compact]):is');
  const compact = is(DOTS).replace('.ab-bot:is', '.ab-bot[data-compact]:is');
  const [sideAt, sideFor] = BOT_MORPH.sides;
  const [backAt, backFor] = BOT_MORPH.fadeBack;
  const lit = BOT_MORPH.lit;
  // the plain dot: shown from the collapse until the dots light up, and while the body grows back out of it
  frames.push('@keyframes ab-bot-core-in{0%{opacity:0}' + n((BOT_MORPH.collapse / lit) * 100) + '%{opacity:0;animation-timing-function:linear}' + n(((BOT_MORPH.collapse + BOT_MORPH.fade) / lit) * 100) + '%{opacity:1}99.9%{opacity:1}100%{opacity:0}}');
  frames.push('@keyframes ab-bot-core-out{0%{opacity:1}' + n((backAt / (backAt + backFor)) * 100) + '%{opacity:1;animation-timing-function:linear}100%{opacity:0}}');
  const rules = [
    '.ab-bot .ab-bot-morph{scale:1;transition:scale ' + SETTLE + '}',
    '.ab-bot .ab-bot-shape{opacity:1;transition:opacity ' + ms(backFor) + ' linear ' + ms(backAt) + '}',
    '.ab-bot .ab-bot-core{opacity:0}',
    '.ab-bot .ab-bot-dots,.ab-bot .ab-bot-mid{opacity:0;transition:opacity 0s}',
    '.ab-bot .ab-bot-side{scale:0;transition:scale ' + ms(BOT_MORPH.sidesBack) + ' ' + BOT_EASE_CSS + '}',
    '.ab-bot .ab-bot-dot{opacity:' + BOT_DOTS.dim + '}',
    // the face turns away quickly before it goes (the reference: 33px in 70 ms)
    at + ' .ab-bot-turn{transition:--ab-yaw ' + SNAP + ',--ab-pitch ' + SNAP + '}',
    at + ' .ab-bot-morph{scale:' + BOT_DOTS.scale + ';transition:scale ' + SETTLE + ' ' + ms(BOT_MORPH.collapse) + '}',
    at + ' .ab-bot-shape{opacity:0;transition:opacity ' + ms(BOT_MORPH.fade) + ' linear ' + ms(BOT_MORPH.collapse) + '}',
    at + ' .ab-bot-core{animation:ab-bot-core-in ' + ms(lit) + ' linear both}',
    at + ' .ab-bot-dots{opacity:1;transition:opacity 0s ' + ms(sideAt) + '}',
    at + ' .ab-bot-mid{opacity:1;transition:opacity 0s ' + ms(lit) + '}',
    at + ' .ab-bot-side{scale:1;transition:scale ' + ms(sideFor) + ' ' + BOT_EASE_CSS + ' ' + ms(sideAt) + '}',
    '.ab-bot:not([data-compact])[data-grow] .ab-bot-core{animation:ab-bot-core-out ' + ms(backAt + backFor) + ' linear both}',
  ];
  // in the dots, each dot lights up in turn once they're all there (left first)
  BOT_DOT_LOOP.tracks.forEach((t, i) => frames.push(keyframes('ab-bot-k-dot-' + i, t)));
  BOT_DOT_LOOP.offsets.forEach((offset, d) => {
    const list = BOT_DOT_LOOP.tracks.map((t, i) => 'ab-bot-k-dot-' + i + ' ' + t.ms + 'ms linear ' + ms(lit - offset) + ' infinite');
    rules.push(at + ' .ab-bot-dot-' + d + '{animation:' + list.join(',') + '}');
  });
  // small places: the bot stays itself, its eyes as they are at rest, and ponders (BOT_COMPACT_LOOPS), each avatar
  // from its own point in the loop and its own way round
  rules.push(compact + ' .ab-bot-turn{--ab-yaw:0;--ab-pitch:0}');
  rules.push(...loop(compact, 'ponder', BOT_COMPACT_LOOPS.thinking ?? [], frames));
  return rules;
}

/**
 * Resting moments (data-moment on a resting avatar, set and cleared by BotAvatar.tsx): a blink, or a glance to the right
 * or the left (the face alone turns: the outline keeps to the pose, so looking at the pointer still narrows it). And the
 * blinks while it works and listens, as a loop.
 */
function moments(frames: string[]): string[] {
  const rest = ".ab-bot[data-mood='rest']";
  const left = BOT_GLANCE.map((t) => ({ ...t, keys: t.keys.map(([at, v, e]): typeof t.keys[number] => [at, t.prop === 'idleYaw' && typeof v === 'number' ? -v : v, e]) }));
  const rules = [
    ...turnFrames(rest + "[data-moment='glance-r']", 'ab-bot-k-glance-r', BOT_GLANCE, frames, true, false, true),
    ...turnFrames(rest + "[data-moment='glance-l']", 'ab-bot-k-glance-l', left, frames, true, false, true),
    ...flatGlance(rest + "[data-moment='glance-r']", 'ab-bot-k-glance-r', BOT_GLANCE, frames),
    ...flatGlance(rest + "[data-moment='glance-l']", 'ab-bot-k-glance-l', left, frames),
  ];
  frames.push(keyframes('ab-bot-k-blink-once', BOT_BLINK_ONCE));
  rules.push(rest + "[data-moment='blink'] .ab-bot-gaze{animation:" + run('ab-bot-k-blink-once', BOT_BLINK_ONCE, false) + '}');
  frames.push(keyframes('ab-bot-k-blink', BOT_BLINK));
  rules.push(is(BOT_BLINK_MOODS) + ' .ab-bot-gaze{animation:' + run('ab-bot-k-blink', BOT_BLINK, true) + '}');
  return rules;
}

/**
 * A glance on the flat face (a resting avatar has no 3D layers, botSolid.ts): the face slides round the body and narrows
 * as the 3D face would, its front --ab-fr px from the turn's middle, in 2D transforms alone.
 */
function flatGlance(at: string, name: string, tracks: readonly BotTrack[], frames: string[]): string[] {
  const yaw = tracks.find((t) => t.prop === 'idleYaw');
  const pitch = tracks.find((t) => t.prop === 'idlePitch');
  const lead = yaw ?? pitch;
  if (!lead) return [];
  const pct = (t: number) => n((t / lead.ms) * 100) + '%';
  const face = sampleTimes(tracks).map((t) => {
    const y = deg(yaw ? sampleTrack(yaw, t, false) : 0);
    const p = deg(pitch ? sampleTrack(pitch, t, false) : 0);
    return pct(t) + '{translate:calc(var(--ab-fr) * ' + n(Math.sin(y) * Math.cos(p)) + 'px) calc(var(--ab-fr) * ' + n(-Math.sin(p)) + 'px);scale:' + n(Math.cos(y)) + ' ' + n(Math.cos(p)) + '}';
  });
  frames.push('@keyframes ' + name + '-flat{' + face.join('') + '}');
  return [at + ' .ab-bot-flat{animation:' + run(name + '-flat', lead, false) + '}'];
}

/** A track's value at every point it needs to be keyed at to be drawn straight between keys: its keys, and every 60 ms through an eased stretch. */
function sampleTimes(tracks: readonly BotTrack[]): number[] {
  const ms = tracks[0]!.ms;
  const ts = new Set<number>([0, ms]);
  for (const t of tracks) {
    t.keys.forEach(([at, , e], i) => {
      ts.add(at);
      const next = t.keys[i + 1];
      if (!next || (e ?? t.ease ?? 'inOut') === 'linear' || JSON.stringify(next[1]) === JSON.stringify(t.keys[i]![1])) return;
      for (let x = at + 60; x < next[0]; x += 60) ts.add(x);
    });
  }
  return [...ts].filter((x) => x >= 0 && x <= ms).sort((p, q) => p - q);
}

const deg = (v: number) => (v * Math.PI) / 180;

/**
 * A loop's head turn (its yaw and pitch tracks: the turn layer's, or the resting glance's) as keyframes on the solid's
 * own layers: the face's rotation (.ab-bot-ball rotate: one axis and angle per key, nodded after it is turned, as the
 * pose's rotateX rotateY) and, unless faceOnly, each volume's outline size (botOutline) on the outline and the face's
 * cut, and its inverse inside the cut. All transforms, so the compositor runs them. Each bot goes its own way round
 * (the face mirrored by --ab-sdir in .ab-bot-lens; the outline is the same either way).
 */
function turnFrames(at: string, name: string, tracks: readonly BotTrack[], frames: string[], faceOnly = false, fromStart = false, once = false): string[] {
  const yaw = tracks.find((t) => t.prop === 'yaw' || t.prop === 'idleYaw');
  const pitch = tracks.find((t) => t.prop === 'pitch' || t.prop === 'idlePitch');
  const lead = yaw ?? pitch;
  if (!lead) return [];
  const times = sampleTimes(tracks);
  const pct = (t: number) => n((t / lead.ms) * 100) + '%';
  let axis: [number, number, number] = [0, 1, 0];
  const face = times.map((t) => {
    const y = yaw ? sampleTrack(yaw, t, false) : 0;
    const p = pitch ? sampleTrack(pitch, t, false) : 0;
    // q = qx(p) ⊗ qy(y): turned, then nodded
    const cx = Math.cos(deg(p) / 2), sx = Math.sin(deg(p) / 2), cy = Math.cos(deg(y) / 2), sy = Math.sin(deg(y) / 2);
    const v: [number, number, number] = [sx * cy, cx * sy, sx * sy];
    const len = Math.hypot(...v);
    if (len > 1e-6) axis = [v[0] / len, v[1] / len, v[2] / len];
    const angle = (2 * Math.atan2(len, cx * cy) * 180) / Math.PI;
    // a whole turn keeps its axis and counts on, so the spin and the flip go right round
    const full = Math.abs(y) >= 359.99 || Math.abs(p) >= 359.99 ? 360 : angle;
    return pct(t) + '{rotate:' + axis.map(n).join(' ') + ' ' + n(full) + 'deg}';
  });
  frames.push('@keyframes ' + name + '-face{' + face.join('') + '}');
  const rules = [at + ' .ab-bot-ball{animation:' + run(name + '-face', lead, !once, fromStart) + '}'];
  if (!once) rules.push(at + ' .ab-bot-lens{scale:calc(var(--ab-k0) * var(--ab-sdir,1)) var(--ab-k0)}');
  if (faceOnly) return rules;
  for (const vol of Object.keys(VOLUMES) as BotVolume[]) {
    if (vol === 'ball') continue;
    const size = times.map((t) => botOutline(vol, yaw ? sampleTrack(yaw, t, false) : 0, pitch ? sampleTrack(pitch, t, false) : 0));
    frames.push('@keyframes ' + name + '-' + vol + '{' + times.map((t, i) => pct(t) + '{scale:' + n(size[i]![0]) + ' ' + n(size[i]![1]) + '}').join('') + '}');
    frames.push('@keyframes ' + name + '-' + vol + '-in{' + times.map((t, i) => pct(t) + '{scale:' + n(1 / size[i]![0]) + ' ' + n(1 / size[i]![1]) + '}').join('') + '}');
    const go = (k: string) => run(k, lead, true, fromStart);
    rules.push(at + " [data-vol='" + vol + "'] :is(.ab-bot-hull>i,.ab-bot-cut){animation:" + go(name + '-' + vol) + '}');
    rules.push(at + " [data-vol='" + vol + "'] .ab-bot-uncut{animation:" + go(name + '-' + vol + '-in') + '}');
  }
  return rules;
}

/** A mood's loop on the solid: its turn as turnFrames, every other track on its own layer (none of the flat drawing's). */
function loop(at: string, mood: string, all: readonly BotTrack[], frames: string[], fromStart = false): string[] {
  const tracks = all.filter((t) => !FLAT.includes(t.layer));
  const rules = turnFrames(at, 'ab-bot-k-' + mood + '-turn', tracks.filter((t) => t.layer === 'turn'), frames, false, fromStart);
  const byLayer = new Map<string, string[]>();
  for (const t of tracks.filter((x) => x.layer !== 'turn')) {
    const name = 'ab-bot-k-' + mood + '-' + t.layer + '-' + t.prop;
    frames.push(keyframes(name, t));
    byLayer.set(t.layer, [...(byLayer.get(t.layer) ?? []), run(name, t, true, fromStart)]);
  }
  for (const [layer, list] of byLayer) rules.push(at + ' .ab-bot-' + layer + '{animation:' + list.join(',') + '}');
  return rules;
}

function build(): string {
  const frames: string[] = [];
  const rules: string[] = [...poses(), ...morph(frames), ...moments(frames)];
  for (const [mood, all] of Object.entries(BOT_LOOPS) as [BotMood, readonly BotTrack[]][]) {
    // the solid runs BOT_SOLID_LOOPS' tracks in place of the same layer and property's
    const solid = BOT_SOLID_LOOPS[mood] ?? [];
    rules.push(...loop(".ab-bot[data-mood='" + mood + "']", mood, all.map((t) => solid.find((x) => x.layer === t.layer && x.prop === t.prop) ?? t), frames, BOT_LOOPS_FROM_START.includes(mood)));
  }
  const cheer = new Map<string, string[]>();
  for (const t of BOT_CHEER) {
    const name = 'ab-bot-k-cheer-' + t.layer + '-' + t.prop;
    frames.push(keyframes(name, t));
    cheer.set(t.layer, [...(cheer.get(t.layer) ?? []), run(name, t, false)]);
  }
  for (const [layer, list] of cheer) rules.push('.ab-bot[data-cheer] .ab-bot-' + layer + '{animation:' + list.join(',') + '}');
  return [...frames, ...rules].join('\n');
}

/** Keyframes and rules for every pose and track; .ab-bot[data-still] and reduced motion (botAvatar.css) override them. */
export const BOT_MOTION_CSS = build();
