/**
 * The app's motion in one place (the 2026-11-14 overhaul, in Rare UI's manner: rareui.com): the curve its parts share,
 * for `motion/react`. CSS has the same curves as tokens (packages/theme
 * tokens.css: `ease-rare`, `ease-spring`…) and the press as `.ab-press` (index.css). Reduced motion is the root's
 * `MotionConfig reducedMotion="user"` (App.tsx) plus index.css's global rule, so nothing here checks it.
 *
 * The app's surfaces are instant (2026-11-27): the command palette, dialogs, menus, popovers and tooltips open and close
 * in one frame, with no fade, scale or blur, and a hover changes colour in the frame the pointer arrives. Settings,
 * tabs, panels and toasts keep short tweens, no springs, no blur, no sliding indicators.
 */

/** ease-out for anything that isn't a spring (fades, colour) */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
