/**
 * How bot avatars move, for every place one is drawn: one state machine (the moods, botShown, botHandoff), the pose
 * each mood holds (BOT_POSES), and the body's keyframe tracks in ms over the avatar's 100×100 box (the hops, the cheer,
 * the dots). The face's motion (the head's turn and nod, where the eyes look, blinks, the happy eyes) is springs, in
 * botRig.ts. The desktop turns the tracks into CSS (components/ui/botAvatarMotion.ts, also used by the agent cursor's
 * overlay); the phone samples them on the UI thread. Change the motion here, never in one app.
 *
 * Every timing below in ms, every distance in viewBox units. It is calm: the silhouette never rolls, wobbles or
 * deforms; only the face moves over it (botRig.ts), and the body only hops and squashes.
 * What it does:
 *   rest       upright and facing you; now and then it blinks or glances to one side (BOT_GLANCE_BEATS, BOT_MOMENTS).
 *   look       the pointer near a resting avatar: the head turns a little toward it (up to 20° at the side, nodding
 *              up to 8°) and the eyes follow it within the visor (botGaze).
 *   listening  you sent something and the turn has started: facing you, eyes a little bigger, looking up at you.
 *   thinking   the avatar shrinks into the middle of three dots, which then light up left to right (a typing indicator
 *              made of the bot). `working` (busy, step unknown) shows the same. In small places (`compact`: a sidebar
 *              row, the chat header, a pinned tile) it never collapses: it stays itself and ponders, looking up to one
 *              side, then the other (BOT_BEATS.ponder).
 *   tool       a tool is running: it looks down to one side as if reading, reads along to the other side, looks back
 *              up at you (BOT_BEATS.tool).
 *   typing     the reply is coming in: turned 14° toward the text, eyes a little bigger.
 *   happy      the reply is done: happy eyes (^ ^) and one soft hop; the happy face stays for BOT_MOTION.happy ms.
 *   needs-you  looks up at you and gives a small hop every few seconds.
 *
 * Body layers, outside in (each a transform layer of its own, so tracks on different layers or properties compose):
 *   joy    the one-shot happy hop                                                     translate, scale
 *   body   a mood's loop (the attention hop)                                         translate, scale
 *   tilt   the pose's lean (none: the silhouette stays upright)                       rotate
 *   dot    each of the three dots, while thinking                                    translate, scale, opacity
 * Joy, body and tilt scale round the avatar's middle, so it stays centred in its place whatever it does.
 * Squash and stretch keep the volume: `squash(k)` is (1/(1-k), 1-k).
 */
import type { BotShape, Part } from '@appubot/protocol';

/**
 * What an avatar is doing (above). `working` is busy with the step unknown (a presence badge alone): it shows as
 * `thinking`. `happy` is what `rest` shows for a while after work ends (botShown); asking for it shows it at once.
 */
export type BotMood = 'rest' | 'happy' | 'listening' | 'thinking' | 'tool' | 'typing' | 'working' | 'needs-you';

/** The moods of a turn at work. */
export const BOT_WORK_MOODS: readonly BotMood[] = ['listening', 'thinking', 'tool', 'typing', 'working'];

export type MotionEase = 'inOut' | 'in' | 'out' | 'linear';
export type BotLayer = 'joy' | 'body' | 'tilt' | 'dot';
export type MotionValue = number | readonly [number, number];
/** [ms into the track, value, easing of the segment that starts here (default: the track's, else inOut)] */
export type MotionKey = readonly [number, MotionValue, MotionEase?];

/** One property of one layer over `ms`. Values: `translate` [x, y] in viewBox units, `scale` [sx, sy], `rotate` degrees, `opacity`. */
export interface BotTrack {
  layer: BotLayer;
  prop: 'translate' | 'scale' | 'rotate' | 'opacity';
  ms: number;
  ease?: MotionEase;
  keys: readonly MotionKey[];
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** Volume-preserving squash (k > 0: wider and shorter) or stretch (k < 0), as [sx, sy]. */
export function squash(k: number): readonly [number, number] {
  return [r3(1 / (1 - k)), r3(1 - k)];
}
const sq = squash;
const ONE = [1, 1] as const;
const O = [0, 0] as const;
const up = (y: number) => [0, -y] as const;

/**
 * How far the eyes can look from the visor's middle, in viewBox units: sideways, up and down, kept small enough that
 * the tall eyes stay inside the visor.
 */
export const BOT_GAZE = { x: 5, up: 2.6, down: 2.2 } as const;

/** A pose: what the avatar eases to in a mood. */
export interface BotPose {
  /** the head's turn, degrees (positive: to the right as you look at it; botRig) */
  turn: number;
  /** the head's nod, degrees (positive: up; botRig) */
  pitch: number;
  /** where the eyes look, viewBox units from the visor's middle */
  gaze: readonly [number, number];
  /** each eye's scale */
  eye: readonly [number, number];
  /** the eyes' shape: our pill, or the happy ^ (happy) */
  face: 'open' | 'happy';
  /** the bot, or the three dots it collapses into */
  form: 'bot' | 'dots';
}

const pose = (p: Partial<BotPose>): BotPose => ({ turn: 0, pitch: 0, gaze: O, eye: ONE, face: 'open', form: 'bot', ...p });

/** Every mood's pose (the face's springs ease to it: botRig.ts). */
export const BOT_POSES: Readonly<Record<BotMood, BotPose>> = {
  // upright, facing you, eyes in the middle
  rest: pose({}),
  // eyes a little bigger, looking up at you
  listening: pose({ gaze: [0, -1.2], eye: [1.06, 1.06] }),
  // facing you as it shrinks into the dots (in small places it stays itself and ponders: BOT_COMPACT_LOOPS)
  thinking: pose({ form: 'dots' }),
  working: pose({ form: 'dots' }),
  // facing you: its beats (botRig BOT_BEATS.tool) turn its head
  tool: pose({}),
  // turned a little toward the text, eyes a little bigger
  typing: pose({ turn: 14, gaze: [1.2, -0.4], eye: [1.05, 1.05] }),
  happy: pose({ face: 'happy' }),
  // looking up at you
  'needs-you': pose({ gaze: [0, -1.6], eye: [1.06, 1.06] }),
};

/* thinking: the dots light up left to right, each for a third of DOTS ms */
const DOTS = 1380;
const LIT = DOTS / 3;

/**
 * The three dots (thinking), in viewBox units: each `r` round, `gap` apart, on the visor's line; the middle one is
 * the body itself shrunk to `scale`. A dot not lit is `dim` opaque.
 */
export const BOT_DOTS = { r: 9.8, gap: 31.4, scale: 0.223, dim: 0.55, ms: DOTS } as const;

/**
 * The collapse into the dots and the growing back, ms from the change of mood.
 * Collapsing: the eyes turn and thin (the thinking pose), the body shrinks into the middle dot from
 * `collapse` ms (eased with BOT_MOTION.settle) and gives way to a plain dot over `fade` ms, the side dots grow in
 * (`sides`: from, for), the dots start lighting up at `lit`. Growing back: the side dots go (`sidesBack` ms), the
 * dot grows back into the body and gives way to it, face and all (`fadeBack`: from, for).
 */
export const BOT_MORPH = {
  collapse: 200,
  fade: 90,
  sides: [270, 70],
  lit: 620,
  sidesBack: 100,
  fadeBack: [70, 100],
} as const;

/** One dot's loop: dim, then lit for its last third (swelling to 1.21 and rising), dim again. */
const DOT: BotTrack[] = [
  { layer: 'dot', prop: 'opacity', ms: DOTS, ease: 'linear', keys: [[0, BOT_DOTS.dim], [DOTS - LIT, BOT_DOTS.dim], [DOTS - LIT + 20, 1], [DOTS - 20, 1], [DOTS, BOT_DOTS.dim]] },
  {
    layer: 'dot', prop: 'scale', ms: DOTS, keys: [
      [0, ONE], [DOTS - LIT, ONE], [DOTS - LIT + 20, [1.07, 1.07]], [DOTS - LIT + 190, [1.21, 1.21]], [DOTS - LIT + 320, [1.21, 1.21]], [DOTS - 20, [1.07, 1.07]], [DOTS, ONE],
    ],
  },
  { layer: 'dot', prop: 'translate', ms: DOTS, keys: [[0, O], [DOTS - LIT, O], [DOTS - LIT + 190, up(2.1)], [DOTS - LIT + 320, up(2.1)], [DOTS, O]] },
];
/** The dots' tracks, and how far into them each dot starts (left lit first, then the middle, then the right). */
export const BOT_DOT_LOOP = { tracks: DOT, offsets: [LIT * 2, LIT, 0] as const };

/** Every mood's body loops. Two tracks never share a layer and property within one mood (CSS runs one animation per
 *  property). They start at a per-avatar point (`motionSeed` × ms). */
export const BOT_LOOPS: Readonly<Partial<Record<BotMood, readonly BotTrack[]>>> = {
  'needs-you': [
    // a small hop for attention: a soft crouch, up 3.5 units, a soft landing, then a pause
    { layer: 'body', prop: 'translate', ms: 2600, keys: [[0, O], [160, O, 'out'], [400, up(3.5), 'in'], [620, O], [2600, O]] },
    { layer: 'body', prop: 'scale', ms: 2600, keys: [[0, ONE], [160, sq(0.05), 'out'], [300, sq(-0.04)], [620, sq(0.04), 'out'], [800, ONE], [2600, ONE]] },
  ],
};

/* the happy hop: HOP ms after the reply is done (once it has grown back out of the dots) */
const HOP = 260;
const CHEER = 1200;
const h = (ms: number) => HOP + ms;

/**
 * The happy hop, once, when work ends (or `cheerKey` changes): a soft crouch, up 4 units, a soft landing, settled in
 * under a second. No roll and no wobble.
 */
export const BOT_CHEER: readonly BotTrack[] = [
  {
    layer: 'joy', prop: 'scale', ms: CHEER, keys: [
      [0, ONE], [h(0), ONE], [h(130), sq(0.06), 'out'], [h(280), sq(-0.05)], [h(470), ONE, 'in'], [h(560), sq(0.04), 'out'], [h(760), ONE], [CHEER, ONE],
    ],
  },
  { layer: 'joy', prop: 'translate', ms: CHEER, keys: [[0, O], [h(130), O, 'out'], [h(330), up(4), 'in'], [h(530), O], [CHEER, O]] },
];

/** Timings outside the tracks. */
export const BOT_MOTION = {
  /**
   * The ease every pose change uses: `x(t) = 1 − e^(−t/τ)`. `snap` is τ for the eyes' shape and the head's lean,
   * `settle` for where the eyes look and the body's size.
   */
  snap: 50,
  settle: 125,
  /** the cheer's length */
  cheer: CHEER,
  /** how long the happy face stays after work ends before it rests */
  happy: 6000,
  /** how near the pointer makes a resting avatar look at it, from its middle, in avatar sizes */
  lookRadius: 1.05,
  /** the face's turn toward the pointer, degrees per unit of looking sideways */
  lookTurn: 20,
  /** the head's nod toward the pointer, degrees per unit of looking up or down */
  lookPitch: 8,
  /** how far the eyes look sideways within the visor on top of the turn */
  lookX: 2.5,
  /** one blink (the agent cursor's own blinks) */
  blink: 160,
  /** how much the agent cursor's eyes swell when it takes a look */
  eyeSwell: 1.14,
  /** the agent cursor's sweep of light over the visor */
  sweep: 1800,
  /** the agent cursor's click squash */
  boing: 680,
} as const;

/** Where each body's bottom is (viewBox y): the ground it squashes onto. */
export const BOT_BASE: Readonly<Record<BotShape, number>> = {
  circle: 94, squircle: 86, square: 93, pill: 82, triangle: 88, hex: 92, cloud: 86, drop: 96,
  egg: 94, ghost: 90, flower: 95, shield: 91, octagon: 93, heart: 90, diamond: 92, bell: 86, mushroom: 93, bear: 96,
};

/**
 * Where each body's middle is (viewBox y: the centroid of its area). A bot is drawn with it on the box's middle, and
 * every whole-body motion turns round it, so a drop or a triangle (heavy at the bottom) sits centred in its place, on the
 * middle of the text beside it, instead of low.
 */
export const BOT_MIDDLE: Readonly<Record<BotShape, number>> = {
  circle: 50, squircle: 51.2, square: 50, pill: 50, triangle: 61.3, hex: 50, cloud: 57.6, drop: 57.6,
  egg: 51.5, ghost: 51.1, flower: 50, shield: 43.4, octagon: 50, heart: 45.3, diamond: 50, bell: 51.5, mushroom: 50.6, bear: 55.4,
};

/** The mood a presence badge implies (no badge: resting). */
export function botMood(presence: 'working' | 'needs-you' | null | undefined): BotMood {
  return presence ?? 'rest';
}

/**
 * A live turn's mood from what it holds so far: `listening` before anything, `typing` once its reply comes in after
 * its last call, `thinking` over a thought, `tool` over a call (running or just done).
 */
export function botWorkMood(parts: readonly Part[] | undefined): BotMood {
  for (let i = (parts?.length ?? 0) - 1; i >= 0; i--) {
    const p = parts![i]!;
    if (p.type === 'text') {
      // a message the bot sent on its own (`said`) is a bubble along the way, not its reply
      if (p.said || !p.text.trim()) continue;
      return 'typing';
    }
    if (p.type === 'thought') return 'thinking';
    if (p.type === 'tool_call') return 'tool';
  }
  return 'listening';
}

/** Whether a change of mood earns the cheer and the happy face: work done, back to rest. */
export function cheersAt(from: BotMood | undefined, to: BotMood): boolean {
  return !!from && BOT_WORK_MOODS.includes(from) && to === 'rest';
}

/**
 * The mood an avatar shows next, from the one it shows (`shown`) and the one it is asked for: work ending in rest
 * shows `happy` (rest again after BOT_MOTION.happy ms: the app's timer), `typing` straight after the dots keeps the
 * dots, `working` shows as `thinking`.
 */
export function botShown(shown: BotMood | undefined, asked: BotMood): BotMood {
  if (asked === 'working') return 'thinking';
  if (asked === 'typing' && (shown === 'thinking' || shown === 'working')) return 'thinking';
  if (cheersAt(shown, asked)) return 'happy';
  if (asked === 'rest' && shown === 'happy') return 'happy';
  return asked;
}

/**
 * How a change of shown mood plays (BOT_MORPH): `collapse` into the dots, `grow` back out of them, or `ease` from
 * one pose to the next.
 */
export function botHandoff(from: BotMood, to: BotMood): 'collapse' | 'grow' | 'ease' {
  const a = BOT_POSES[from].form;
  const b = BOT_POSES[to].form;
  return a === b ? 'ease' : b === 'dots' ? 'collapse' : 'grow';
}

/**
 * Where a resting avatar looks with the pointer `dx`, `dy` px from its middle (`size` px across): null beyond
 * BOT_MOTION.lookRadius sizes, else the face's turn toward it (degrees), the eyes' place within the visor
 * (viewBox units: BOT_GAZE's reach up and down, BOT_MOTION.lookX sideways, all of it from a third of a size out) and
 * the head's nod toward it (`pitch`).
 */
export function botGaze(dx: number, dy: number, size: number): { turn: number; pitch: number; x: number; y: number } | null {
  const dist = Math.hypot(dx, dy);
  if (!(size > 0) || dist > BOT_MOTION.lookRadius * size) return null;
  const k = 1 / Math.max(dist, size / 3);
  const ux = dx * k;
  const uy = dy * k;
  return {
    turn: r3(ux * BOT_MOTION.lookTurn) || 0,
    pitch: r3(-uy * BOT_MOTION.lookPitch) || 0,
    x: r3(ux * BOT_MOTION.lookX) || 0,
    y: r3(uy * (uy < 0 ? BOT_GAZE.up : BOT_GAZE.down)) || 0,
  };
}

/** 0..1 from any string, so each avatar starts its loops at its own point and a row of bots never moves together. */
export function motionSeed(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** The CSS curve for the pose ease over 4τ (where it is 98% of the way): within 0.008 of it everywhere. */
export const BOT_EASE_CSS = 'cubic-bezier(.125,.5,.3,1)';

/** The pose ease's progress `t` ms into a change with time constant `tau`: 0..1, reaching 1 at 4τ like the CSS. */
export function poseEase(t: number, tau: number): number {
  if (t <= 0) return 0;
  if (t >= 4 * tau) return 1;
  return (1 - Math.exp(-t / tau)) / (1 - Math.exp(-4));
}

/** The eased progress of a segment, matching the CSS curves the desktop uses (botAvatarMotion.ts). */
export function motionEase(e: MotionEase, p: number): number {
  if (e === 'in') return p * p * p;
  if (e === 'out') return 1 - (1 - p) ** 3;
  if (e === 'linear') return p;
  return 0.5 - 0.5 * Math.cos(Math.PI * p);
}

/**
 * A track's value at `t` ms (component `c` of a pair). Loops wrap; one-shots hold their ends. The phone runs a
 * worklet copy of this; this one is for tests and anything off the UI thread.
 */
export function sampleTrack(tr: BotTrack, t: number, loop: boolean, c: 0 | 1 = 0): number {
  const x = loop ? ((t % tr.ms) + tr.ms) % tr.ms : Math.max(0, Math.min(t, tr.ms));
  const k = tr.keys;
  let i = 0;
  while (i < k.length - 2 && k[i + 1]![0] <= x) i++;
  const a = k[i]!;
  const b = k[i + 1] ?? a;
  const va = typeof a[1] === 'number' ? a[1] : a[1][c];
  const vb = typeof b[1] === 'number' ? b[1] : b[1][c];
  const span = b[0] - a[0];
  const p = span > 0 ? motionEase(a[2] ?? tr.ease ?? 'inOut', Math.max(0, Math.min(1, (x - a[0]) / span))) : 1;
  return va + (vb - va) * p;
}

/**
 * How the app spaces resting moments, for the whole window at once: every `tick` ms, with chance `chance`, one resting
 * avatar on screen (picked at random) has one, at least `gap` ms after the last one ended. So there is a moment about
 * every gap + tick / chance ms (8.5 s) however many bots are showing, and a screen full of them costs no more than one;
 * a moment is a blink `blink` of the time, else a glance.
 */
export const BOT_MOMENTS = { tick: 1000, chance: 0.2, gap: 3500, blink: 0.8 } as const;
