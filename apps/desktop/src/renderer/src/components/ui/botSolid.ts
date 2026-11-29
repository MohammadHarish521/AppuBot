/**
 * The bot avatar drawn as a solid, as markup: the app's BotAvatar.tsx and the agent cursor's overlay page
 * (main/electron/agentCursorPage.ts) both draw this, so the bot on the screen is the one in the app. Pure TS on purpose
 * (tsconfig.node.json includes it).
 *
 * The body is a volume in one flat colour: the round bot a ball, the others a rounded pebble or a thick slab of their
 * outline (VOLUMES). There is no shading anywhere; it reads as a solid because its outline turns like one: as the head
 * turns and nods, the outline is as wide and tall as that volume is seen from there (botOutline: a slab its front
 * foreshortened plus its side, a pebble an ellipse's), so a ball stays round, a slab edge-on is as thin as it is deep,
 * and facing you it is exactly the flat drawing.
 *
 * The face (visor and eyes) sits on the front of the volume, on a curve of its own (a sphere faceR round, centred faceZ
 * from the body's middle), in CSS 3D seen through a lens LENS units away: the visor is STRIPS slices of itself, each on
 * a plane tangent to that curve, the eyes on planes just above it, so as the head turns the face wraps round the body,
 * the near side bigger, and a piece facing away is hidden. It is cut to the turned outline, so nothing pokes past the
 * body's edge.
 *
 * At rest it faces you and holds still, so it is drawn flat instead (.ab-bot-flat: the visor and eyes where the 3D face
 * projects them, botAvatar.css swaps them): a resting avatar then has no 3D layers at all, which a compositor would
 * otherwise redraw on every frame anything else on the screen moves.
 *
 * Layers (each its own element, so the motion can move each with transforms alone, which the compositor runs off the
 * main thread): .ab-bot-fill › joy › body › tilt › morph › turn › .ab-bot-shape › (.ab-bot-hull › i: the outline) and
 * (.ab-bot-cut › .ab-bot-uncut › .ab-bot-lens › .ab-bot-solid › .ab-bot-ball › planes: the face), each eye's plane ›
 * .ab-bot-look › .ab-bot-gaze (blinks) › .ab-bot-eye (its shape) › the eye's drawing; beside the cut, .ab-bot-flat with
 * the same eyes (.ab-bot-fe › .ab-bot-look › .ab-bot-gaze › .ab-bot-eye); then the plain dot and the three
 * dots it collapses into while thinking. A picture (a photo character) is drawn as a round photo instead, with no face.
 */
import { BOT_DOTS, type BotAvatarLook, type BotFigure, type RoundRect } from '@appubot/chat-core';
import type { BotShape } from '@appubot/protocol';

/** How far away the lens is, in viewBox units: near enough that the near eye shows bigger on a turn. */
export const LENS = 320;
/** Visor slices: enough that the curve has no visible corners at 200 px. */
const STRIPS = 14;
/** The box an eye is drawn in, on its plane (room for the look and the bigger eyes). */
const EYE_BOX = 30;

/**
 * The kinds of volume: how deep (a share of the width, dw) and how round (r; 0 a slab with straight sides, 1 an
 * ellipsoid). The ball is a true sphere, whose outline never changes.
 */
export const VOLUMES = { ball: { dw: 1, r: 1 }, pebble: { dw: 0.78, r: 0.92 }, slab: { dw: 0.46, r: 0.55 } } as const;
export type BotVolume = keyof typeof VOLUMES;
const PEBBLES: readonly BotShape[] = ['squircle', 'egg', 'drop', 'bear', 'ghost', 'cloud', 'pill'];

/** A figure's volume: the round bot a ball, the soft shapes and custom characters pebbles, the rest slabs. */
export function botVolume(figure: BotFigure): BotVolume {
  if (typeof figure !== 'string') return 'pebble';
  return figure === 'circle' ? 'ball' : PEBBLES.includes(figure) ? 'pebble' : 'slab';
}

/** How wide (sx) and tall (sy) a volume's outline is with the head turned yaw and nodded pitch degrees, facing you 1. */
export function botOutline(vol: BotVolume, yaw: number, pitch: number): [number, number] {
  const { dw, r } = VOLUMES[vol];
  const side = (deg: number) => {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    return (1 - r) * (Math.abs(c) + dw * Math.abs(s)) + r * Math.hypot(c, dw * s);
  };
  return [side(yaw), side(pitch)];
}

const n = (v: number) => String(+v.toFixed(3));
const attr = (v: string) => v.replace(/[&"<>']/g, (c) => '&#' + c.charCodeAt(0) + ';');

/** The face's curve on a figure: its radius, and where its centre is from the body's middle (toward you). */
export function botFaceCurve(look: BotAvatarLook, vol: BotVolume): { r: number; z: number } {
  const depth = VOLUMES[vol].dw * 88;
  // the ball's own; on a pebble its depth; on a slab flatter, so the visor stays on its front
  const r = vol === 'ball' ? 44 : vol === 'pebble' ? depth / 2 : Math.max(look.visor.w * 0.8, depth / 2);
  return { r, z: depth / 2 - r };
}

/** A closed, smiling eye in place of the open one e (the app icon's happy eyes). */
function smile(e: RoundRect, ink: string, cls: string): string {
  const r = e.w * 0.6;
  const cx = e.x + e.w / 2;
  const cy = e.y + e.h / 2 + r * 0.42;
  return '<path class="' + cls + '" d="M' + n(cx - r) + ' ' + n(cy) + 'A' + n(r) + ' ' + n(r) + ' 0 0 1 ' + n(cx + r) + ' ' + n(cy)
    + '" fill="none" stroke="' + attr(ink) + '" stroke-width="' + n(e.w * 0.44) + '" stroke-linecap="round"/>';
}

/** A round dot, its middle at (x, y). */
const disc = (cls: string, x: number, y: number, r: number, fill: string, extra = '') =>
  '<span class="' + cls + '" style="left:' + n(x - r) + 'px;top:' + n(y - r) + 'px;width:' + n(2 * r) + 'px;height:' + n(2 * r) + 'px;background:' + attr(fill) + extra + '"></span>';

/**
 * The inside of an avatar's 100×100 stage (above). middle is the body's middle (chat-core BOT_MIDDLE), which everything
 * turns round. happy: the app icon's face, eyes closed in a smile. photo: a picture's URL, drawn round in place of the
 * body and face.
 */
export function botSolidHtml(o: { look: BotAvatarLook; figure: BotFigure; middle: number; happy?: boolean; photo?: string }): string {
  const { look, middle } = o;
  const v = look.visor;
  const cx = v.x + v.w / 2;
  const fill = look.fill[1];
  let shape: string;
  if (o.photo) {
    shape = '<span class="ab-bot-shape"><span class="ab-bot-photo"><img src="' + attr(o.photo) + '" alt="" draggable="false"></span></span>';
  } else {
    const vol = botVolume(o.figure);
    const curve = botFaceCurve(look, vol);
    const faceDy = v.y + v.h / 2 - middle;
    // a plane centred on the body's middle, moved to the face's height and set on the face's curve a radians round
    const on = (a: number, r: number) => 'translateY(' + n(faceDy) + 'px) translateZ(' + n(curve.z) + 'px) rotateY(' + n((a * 180) / Math.PI) + 'deg) translateZ(' + n(r) + 'px)';
    const step = v.w / STRIPS;
    const strips = Array.from({ length: STRIPS }, (_, i) => {
      const from = -v.w / 2 + i * step;
      const w = step + 1.2;
      return '<span class="ab-bot-plane" style="left:' + n(cx - w / 2) + 'px;top:' + n(middle - v.h / 2) + 'px;width:' + n(w) + 'px;height:' + n(v.h) + 'px;transform:' + on((from + step / 2) / curve.r, curve.r) + '">'
        + '<span class="ab-bot-visor" style="left:' + n(-(from + v.w / 2) + 0.6) + 'px;width:' + n(v.w) + 'px;height:' + n(v.h) + 'px;border-radius:' + n(v.r) + 'px;background:' + attr(look.glass[0]) + '"></span></span>';
    }).join('');
    const { dw, r } = VOLUMES[vol];
    const k0 = (LENS - (curve.z + curve.r)) / LENS;
    // how big a point on the face's curve a radians round (rr from its centre) shows facing you: 1 in the middle
    const seen = (a: number, rr: number) => (LENS / (LENS - curve.z - rr * Math.cos(a))) * k0;
    const flatEyes: string[] = [];
    const eyes = look.eyes.map((e, i) => {
      const ecx = e.x + e.w / 2;
      const ecy = e.y + e.h / 2;
      const box = n(ecx - EYE_BOX / 2) + ' ' + n(ecy - EYE_BOX / 2) + ' ' + EYE_BOX + ' ' + EYE_BOX;
      const pill = '<rect class="ab-bot-pill" x="' + n(e.x) + '" y="' + n(e.y) + '" width="' + n(e.w) + '" height="' + n(e.h) + '" rx="' + n(e.r) + '" fill="' + attr(look.eye) + '" style="--ab-rx:' + n(e.r) + ';--ab-ry:' + n(e.h / 2) + '"/>';
      const drawn = o.happy ? smile(e, look.eye, 'ab-bot-smile') : pill + smile(e, look.eye, 'ab-bot-arc');
      const svg = (w: number, h: number) => '<svg viewBox="' + box + '" width="' + n(w) + '" height="' + n(h) + '" preserveAspectRatio="none" overflow="visible" aria-hidden="true">' + drawn + '</svg>';
      const inner = (w: number, h: number) => '<span class="ab-bot-look"><span class="ab-bot-gaze"><span class="ab-bot-eye ab-bot-eye' + (i ? 'R' : 'L') + '">' + svg(w, h) + '</span></span></span>';
      const a = (ecx - cx) / curve.r;
      const k = seen(a, curve.r + 0.4);
      const fw = EYE_BOX * k * Math.cos(a);
      const fx = cx + (curve.r + 0.4) * Math.sin(a) * k;
      const fy = middle + faceDy * k;
      flatEyes.push('<span class="ab-bot-fe" style="left:' + n(fx - fw / 2) + 'px;top:' + n(fy - (EYE_BOX * k) / 2) + 'px;width:' + n(fw) + 'px;height:' + n(EYE_BOX * k) + 'px">' + inner(fw, EYE_BOX * k) + '</span>');
      return '<span class="ab-bot-plane" style="left:' + n(cx - EYE_BOX / 2) + 'px;top:' + n(middle - EYE_BOX / 2) + 'px;width:' + EYE_BOX + 'px;height:' + EYE_BOX + 'px;transform:' + on(a, curve.r + 0.4) + '">' + inner(EYE_BOX, EYE_BOX) + '</span>';
    }).join('');
    // the visor facing you: as wide as its ends project, its middle as tall as drawn
    const half = v.w / 2 / curve.r;
    const vw = 2 * curve.r * Math.sin(half) * seen(half, curve.r);
    const flat = '<span class="ab-bot-flat" style="--ab-fr:' + n(curve.z + curve.r) + ';transform-origin:' + n(cx) + 'px ' + n(v.y + v.h / 2) + 'px"><span class="ab-bot-visor" style="left:' + n(cx - vw / 2) + 'px;top:' + n(v.y) + 'px;width:' + n(vw) + 'px;height:' + n(v.h) + 'px;border-radius:' + n(v.r) + 'px;background:' + attr(look.glass[0]) + '"></span>' + flatEyes.join('') + '</span>';
    const vars = "--ab-path:path('" + look.body + "');--ab-fill:" + attr(fill) + ';--ab-dw:' + dw + ';--ab-r:' + r + ';--ab-mx:' + n(cx) + 'px;--ab-my:' + n(middle) + 'px;--ab-k0:' + n(k0);
    shape = '<span class="ab-bot-shape" data-vol="' + vol + '" style="' + vars + '">'
      + '<span class="ab-bot-hull' + (look.outline ? ' ab-bot-light' : '') + '"><i></i></span>'
      + '<span class="ab-bot-cut"><span class="ab-bot-uncut"><span class="ab-bot-lens"><span class="ab-bot-solid" style="perspective:' + LENS + 'px;perspective-origin:' + n(cx) + 'px ' + n(middle) + 'px">'
      + '<span class="ab-bot-ball" style="transform-origin:' + n(cx) + 'px ' + n(middle) + 'px">' + strips + eyes + '</span></span></span></span></span>' + flat + '</span>';
  }
  const dots = [-1, 0, 1].map((k) => {
    const x = 50 + k * BOT_DOTS.gap;
    const r = BOT_DOTS.r;
    return '<span class="' + (k ? 'ab-bot-side' : 'ab-bot-mid') + '" style="left:' + n(x - r) + 'px;top:' + n(middle - r) + 'px;width:' + n(2 * r) + 'px;height:' + n(2 * r) + 'px">'
      + disc('ab-bot-dot ab-bot-dot-' + (k + 1), r, r, r, fill) + '</span>';
  }).join('');
  return '<span class="ab-bot-fill" style="translate:0 ' + n(50 - middle) + 'px"><span class="ab-bot-joy"><span class="ab-bot-body"><span class="ab-bot-tilt">'
    + '<span class="ab-bot-morph" style="transform-origin:50px ' + n(middle) + 'px">'
    + '<span class="ab-bot-turn">' + shape + '</span>'
    + disc('ab-bot-core', 50, middle, BOT_DOTS.r / BOT_DOTS.scale, fill)
    + '</span>'
    + '<span class="ab-bot-dots">' + dots + '</span>'
    + '</span></span></span></span>';
}
