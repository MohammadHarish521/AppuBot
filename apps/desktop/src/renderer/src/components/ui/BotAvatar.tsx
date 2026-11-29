/**
 * Bot avatar: a body in the bot's colour wearing a dark visor with two eyes, drawn as a solid that turns (botSolid.ts:
 * one flat colour, no shading; the outline turns like a volume and the face wraps round it in CSS 3D). The geometry and
 * colours are chat-core's (botAvatarLook), the motion too (botMotion.ts, shared with the phone: its state machine,
 * poses and tracks, as CSS from botAvatarMotion.ts plus botAvatar.css; the agent cursor's overlay uses the same markup
 * and CSS). Resting it faces you and now and then blinks or glances aside (moments, below); when the pointer comes near it turns its head
 * toward it and follows it with its eyes; thinking, it turns away and collapses into three dots that light up in turn
 * (in small places, compact, it stays itself and turns its head to look up to one side, then the other); on a tool it
 * runs the working routine (glances, blinks, flips, looks about, rolls, spins and wobbles); typing, it turns toward the
 * text; done, it grows back with happy eyes, wobbles like jelly and dances, and stays happy a while. Every motion turns
 * round the avatar's middle, so it stays centred. Needing you it hops for attention. Pressed it squishes and springs
 * back. Each bot has its own tempo and way round (botVariety). happy draws the app icon's face (scripts/make-icon.mjs):
 * both eyes closed in a smile, for AppuBot itself. A bot wearing a custom character (Bot.characterId, chat-core
 * characters.ts) is drawn as that character, looked up in the store's library: an outline gets the visor and the motion,
 * a picture is shown round (characterPhotos.ts) and keeps the hops and the cheer; a gone one draws its shape. Where a
 * place asks for it (`badge`: only the sidebar's bot list), a chief (Bot.chief) wears a gold star badge on its
 * bottom-right edge (chat-core chiefBadge.ts), still while the head moves, ringed in the surface behind it (BADGE below).
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Bot, BotShape, Character } from '@appubot/protocol';
import {
  BOT_BLINK_ONCE, BOT_GLANCE, BOT_MIDDLE, BOT_MOMENTS, BOT_MOTION, CHIEF_BADGE, botAvatarLook, botGaze, botHandoff, botMood, botShown, characterKey, chiefBadgeSvg, motionSeed, type BotFigure, type BotMood,
} from '@appubot/chat-core';
import { useStore } from '../../lib/store';
import { useCharacterPhoto } from '../../lib/characterPhotos';
import { BOT_MOTION_CSS, BOT_MOTION_VARS, botVariety } from './botAvatarMotion';
import { botSolidHtml } from './botSolid';
import { cn } from './cn';

// the motion's keyframes, once per document
if (typeof document !== 'undefined' && !document.getElementById('ab-bot-motion')) {
  const el = document.createElement('style');
  el.id = 'ab-bot-motion';
  el.textContent = BOT_MOTION_CSS;
  document.head.append(el);
}

/* Looking at the pointer: one listener for every resting avatar that can see it. Each frame the pointer moved, every
   one reads where it is (all reads, then all writes) and looks (botGaze) or stops looking. */
const lookers = new Set<HTMLElement>();
let pointer: { x: number; y: number } | null = null;
let frame = 0;
const calm = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)');

function look(): void {
  frame = 0;
  const els = [...lookers];
  const gazes = els.map((el) => {
    if (!pointer || calm?.matches) return null;
    const r = el.getBoundingClientRect();
    return botGaze(pointer.x - (r.left + r.width / 2), pointer.y - (r.top + r.height / 2), r.width);
  });
  els.forEach((el, i) => {
    const g = gazes[i];
    if (!g) { delete el.dataset.look; return; }
    const vars: Record<string, number> = { '--ab-lyaw': g.turn, '--ab-lpitch': g.pitch, '--ab-gx': g.x, '--ab-gy': g.y, '--ab-lr': g.rotate };
    for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, String(v));
    el.dataset.look = '';
  });
}
const soon = () => { if (!frame) frame = requestAnimationFrame(look); };
const onMove = (e: PointerEvent) => { pointer = { x: e.clientX, y: e.clientY }; soon(); };
const onLeave = () => { pointer = null; soon(); };

function useLookAt(ref: RefObject<HTMLSpanElement | null>, on: boolean): void {
  useEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    if (!lookers.size) {
      window.addEventListener('pointermove', onMove, { passive: true });
      document.documentElement.addEventListener('pointerleave', onLeave);
    }
    lookers.add(el);
    soon();
    return () => {
      lookers.delete(el);
      delete el.dataset.look;
      if (lookers.size) return;
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [ref, on]);
}

/* Resting moments (chat-core BOT_MOMENTS): one shared timer now and then has one resting avatar the window can show
   blink or glance aside, a short animation that then stops (data-moment, botAvatarMotion.ts). None while the window is
   hidden or motion is reduced, and none for an avatar scrolled out of sight (seen, kept by one IntersectionObserver), so
   resting bots cost nothing between moments. */
const seen = new Set<HTMLElement>();
let watcher: IntersectionObserver | null = null;
let watched = 0;
let ticker = 0;
let freeAt = 0;

function moment(): void {
  if (document.visibilityState !== 'visible' || calm?.matches || Date.now() < freeAt || !seen.size || Math.random() >= BOT_MOMENTS.chance) return;
  const els = [...seen];
  const el = els[Math.floor(Math.random() * els.length)]!;
  const blink = Math.random() < BOT_MOMENTS.blink;
  const ms = blink ? BOT_BLINK_ONCE.ms : BOT_GLANCE[0]!.ms;
  el.dataset.moment = blink ? 'blink' : Math.random() < 0.5 ? 'glance-l' : 'glance-r';
  freeAt = Date.now() + ms + BOT_MOMENTS.gap;
  setTimeout(() => { delete el.dataset.moment; }, ms + 40);
}

function useMoments(ref: RefObject<HTMLSpanElement | null>, on: boolean): void {
  useEffect(() => {
    const el = ref.current;
    if (!on || !el || typeof IntersectionObserver === 'undefined') return;
    watcher ??= new IntersectionObserver((entries) => { for (const e of entries) (e.isIntersecting ? seen.add(e.target as HTMLElement) : seen.delete(e.target as HTMLElement)); });
    watcher.observe(el);
    if (!watched++) ticker = window.setInterval(moment, BOT_MOMENTS.tick);
    return () => {
      watcher?.unobserve(el);
      seen.delete(el);
      delete el.dataset.moment;
      if (--watched) return;
      clearInterval(ticker);
      ticker = 0;
    };
  }, [ref, on]);
}

/**
 * The mood an avatar shows for the one it's asked for (chat-core botShown): work ending shows `happy` for
 * BOT_MOTION.happy ms (the cheer plays at its start, `cheering`), `cheerKey` cheers on demand, and growing back out of
 * the dots is flagged (`growing`) while the dot gives way to the body. Without `live` it shows the mood as asked.
 */
function useShownMood(mood: BotMood, live: boolean, cheerKey?: number): { shown: BotMood; cheering: boolean; growing: boolean } {
  const [state, setState] = useState(() => ({ shown: botShown(undefined, mood), cheers: 0, grows: 0 }));
  const asked = useRef(mood);
  const [cheering, setCheering] = useState(false);
  const [growing, setGrowing] = useState(false);
  useEffect(() => {
    if (asked.current === mood) return;
    asked.current = mood;
    setState((s) => {
      const shown = live ? botShown(s.shown, mood) : botShown(undefined, mood);
      if (shown === s.shown) return s;
      return { shown, cheers: s.cheers + (shown === 'happy' ? 1 : 0), grows: s.grows + (botHandoff(s.shown, shown) === 'grow' ? 1 : 0) };
    });
  }, [mood, live]);
  useEffect(() => {
    if (!live || !cheerKey) return;
    setState((s) => ({ shown: 'happy', cheers: s.cheers + 1, grows: s.grows + (botHandoff(s.shown, 'happy') === 'grow' ? 1 : 0) }));
  }, [cheerKey, live]);
  useEffect(() => {
    if (!state.cheers) return;
    setCheering(true);
    const done = setTimeout(() => setCheering(false), BOT_MOTION.cheer);
    const rest = setTimeout(() => setState((s) => (s.shown === 'happy' && asked.current === 'rest' ? { ...s, shown: 'rest' } : s)), BOT_MOTION.happy);
    return () => { clearTimeout(done); clearTimeout(rest); setCheering(false); };
  }, [state.cheers]);
  useEffect(() => {
    if (!state.grows) return;
    setGrowing(true);
    const t = setTimeout(() => setGrowing(false), 4 * BOT_MOTION.settle);
    return () => { clearTimeout(t); setGrowing(false); };
  }, [state.grows]);
  return { shown: state.shown, cheering: cheering && state.shown === 'happy', growing };
}


/** the chief's badge, over everything and never moving with the head; its ring the surface behind the avatar (as the presence dot's) */
const BADGE_RING = 'var(--ab-coat-solid,var(--ab-bg))';
const BADGE = chiefBadgeSvg('currentColor');

export type BotPresence = 'working' | 'needs-you' | null;

/** A picture character (a photo the user cropped): drawn round, no face. */
const photoOf = (f: BotFigure): string | undefined => (typeof f === 'object' && (f as Partial<Character>).photo ? (f as Character).id : undefined);

export function BotAvatar({ bot, shape: shapeProp, figure: figureProp, color: colorProp, size = 32, presence, mood: moodProp, still, compact, cheer = true, cheerKey, happy, badge: badgeProp, className }: {
  bot?: (Pick<Bot, 'shape' | 'color' | 'characterId'> & { chief?: boolean }) | null;
  shape?: BotShape;
  /** what to draw, over the bot's own: a shape or a character (the look pickers' previews) */
  figure?: BotFigure;
  color?: string;
  /** the app icon's happy eyes: both closed in a smile (AppuBot itself, not a bot) */
  happy?: boolean;
  /** px */
  size?: number;
  /** the corner badge; also sets the mood unless mood is given */
  presence?: BotPresence;
  /** what it is doing (chat-core BotMood; a live turn's: botWorkMood) */
  mood?: BotMood;
  /** no motion at all */
  still?: boolean;
  /** a small place (a sidebar row, the chat header, a pinned tile): thinking, it stays itself, eyes as at rest, and ponders */
  compact?: boolean;
  /** the happy face and cheer when work ends (default on) */
  cheer?: boolean;
  /** cheer once now, and again whenever this changes (the character picker's Happy) */
  cheerKey?: number;
  /** a chief wears its badge here (only the sidebar's bot list asks); none under CHIEF_BADGE.min px. With it, presence sits top-right */
  badge?: boolean;
  className?: string;
}) {
  const uid = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const worn = useStore((s) => (bot?.characterId && !figureProp && !shapeProp ? s.characters.find((c) => c.id === bot.characterId) : undefined));
  const figure = figureProp ?? shapeProp ?? worn ?? bot?.shape ?? 'circle';
  const color = colorProp ?? bot?.color ?? '#8E8E93';
  const photoId = photoOf(figure);
  const photo = useCharacterPhoto(photoId);
  // a picture not loaded yet (or gone) shows the round bot in its colour meanwhile
  const drawn: BotFigure = photoId ? 'circle' : figure;
  const middle = photoId ? 50 : typeof drawn === 'string' ? BOT_MIDDLE[drawn] ?? 50 : 50;
  const key = (typeof drawn === 'string' ? drawn : characterKey(drawn)) + ' ' + color + (happy ? ' happy' : '') + (photo ? ' ' + photo.length + photo.slice(-24) : '');
  const html = useMemo(() => botSolidHtml({ look: botAvatarLook(drawn, color), figure: drawn, middle, happy, photo }), [key]);
  const { shown, cheering, growing } = useShownMood(moodProp ?? botMood(presence), cheer && !still, cheerKey);
  const calmed = !!className?.split(/\s+/).includes('ab-bot-calm');
  useLookAt(ref, !still && !calmed && shown === 'rest' && size >= 16 && !photo);
  useMoments(ref, !still && shown === 'rest' && size >= 16 && !photo);
  const badge = !!badgeProp && !!bot?.chief && size >= CHIEF_BADGE.min;
  const dot = Math.max(7, Math.round(size * 0.24));
  const style = { width: size, height: size, ...BOT_MOTION_VARS, ...botVariety(motionSeed(uid)), '--ab-cy': middle } as CSSProperties;
  return (
    <span
      ref={ref}
      className={cn('ab-bot relative inline-block shrink-0 select-none', className)}
      data-mood={shown}
      data-still={still || undefined}
      data-compact={compact || undefined}
      data-cheer={cheering || undefined}
      data-grow={growing || undefined}
      data-photo={photo ? '' : undefined}
      style={style}
    >
      <span className="ab-bot-stage" style={{ transform: `scale(${size / 100})`, transformOrigin: '0 0' }} aria-hidden dangerouslySetInnerHTML={{ __html: html }} />
      {badge ? (
        <svg viewBox="0 0 100 100" overflow="visible" width={size} height={size} className="ab-bot-badge pointer-events-none absolute top-0 left-0" style={{ color: BADGE_RING }} aria-hidden dangerouslySetInnerHTML={{ __html: BADGE }} />
      ) : null}
      {presence ? (
        <span
          className={cn('absolute -right-px rounded-full', badge ? '-top-px' : '-bottom-px', 'ring-2 ring-[var(--ab-coat-solid,var(--ab-bg))]', presence === 'working' ? 'bg-accent' : 'bg-attention')}
          style={{ width: dot, height: dot }}
        />
      ) : null}
    </span>
  );
}
