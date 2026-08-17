/**
 * ══════════════════════════════════════════════════════════════════════════
 *  AD SLOT — the sticky bottom banner.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * DOM, not canvas. The failure this prevents is a rewrite: a live ad tag (GPT /
 * AdSense / IMA) renders its own iframe and cannot paint into a 2D context, so
 * a canvas-drawn banner would have to be thrown away the day real demand is
 * wired in. Building it as DOM now means the integration point is already
 * correct, and `mountAdCreative()` is that point.
 *
 * Visibility is driven ONCE PER FRAME from main.ts's render callback, never
 * from inside a scene. A scene that shows and hides the banner itself is a
 * scene that gets it wrong on the one transition nobody tested.
 *
 * Ported from the sibling games with exactly one deliberate difference: the
 * house creative paints a FLAT background rather than a linear-gradient,
 * because IKEA has no gradients anywhere in its identity and a gradient on an
 * IKEA surface is the most visible possible off-brand tell. `AD.bgAccent`
 * still exists and still equals `AD.bg`, so the shape of the config stays
 * identical to the siblings'.
 */

import type { Viewport } from '../render/canvas';
import { AD, FONT_STACK_CSS } from '../config/theme';

let root: HTMLElement | null = null;
let creative: HTMLElement | null = null;
let visible = false;

export function initAdSlot(): void {
  if (!AD.enabled) return;
  root = document.getElementById('ad-slot');
  if (!root) return;

  const frame = document.createElement('div');
  frame.id = 'ad-frame';
  frame.style.cssText = [
    'position:relative',
    `width:min(100%, ${AD.maxWidth}px)`,
    `height:${AD.height}px`,
    // Square. The whole game is pills-or-squares and a banner is not a button.
    'border-radius:0',
    'overflow:hidden',
  ].join(';');

  // The small "AD" marker sits OUTSIDE the creative so a real tag can replace
  // #ad-creative wholesale without taking the disclosure label with it.
  const label = document.createElement('span');
  label.textContent = AD.label;
  label.style.cssText = [
    'position:absolute',
    'top:2px',
    'left:4px',
    'z-index:2',
    'font-size:8px',
    'font-weight:700',
    'letter-spacing:0.12em',
    `color:${AD.labelColor}`,
    'pointer-events:none',
  ].join(';');

  creative = document.createElement('div');
  creative.id = 'ad-creative';
  creative.style.cssText = 'width:100%;height:100%';
  creative.appendChild(buildHouseCreative());

  frame.appendChild(creative);
  frame.appendChild(label);
  root.appendChild(frame);
}

/**
 * The house creative IS the IKEA brand bar: solid blue field, the square mark,
 * one short line, a yellow pill. It is the same object as the play masthead at
 * banner height, which is why it reads as part of the store rather than as an
 * ad interrupting a game about the store.
 */
function buildHouseCreative(): HTMLElement {
  const c = AD.houseCreative;

  const a = document.createElement('a');
  a.href = c.href;
  // A real banner is clickable, so this one is too — but it opens a new tab so
  // a mis-tap can never destroy an in-progress run.
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.style.cssText = [
    'display:flex',
    'align-items:center',
    'gap:8px',
    'width:100%',
    'height:100%',
    'padding:0 8px',
    `background:${c.bg}`,
    'text-decoration:none',
    `font-family:${FONT_STACK_CSS}`,
  ].join(';');

  const logo = document.createElement('img');
  logo.src = c.logo;
  logo.alt = '';
  logo.style.cssText = 'width:36px;height:36px;flex:0 0 auto';

  const text = document.createElement('div');
  text.style.cssText = 'flex:1 1 auto;min-width:0;line-height:1.15';

  const headline = document.createElement('div');
  headline.textContent = c.headline;
  headline.style.cssText = [
    `color:${c.headlineColor}`,
    'font-size:13px',
    // 700, not 800: IKEA's type has only 400 and 700, and the browser would
    // synthesise anything else into a visibly smeared faux-bold.
    'font-weight:700',
    'letter-spacing:0.02em',
    'white-space:nowrap',
    'overflow:hidden',
    'text-overflow:ellipsis',
  ].join(';');

  const subline = document.createElement('div');
  subline.textContent = c.subline;
  subline.style.cssText = [
    `color:${c.sublineColor}`,
    'font-size:10px',
    'font-weight:400',
    'white-space:nowrap',
    'overflow:hidden',
    'text-overflow:ellipsis',
  ].join(';');

  const cta = document.createElement('span');
  cta.textContent = c.cta;
  cta.style.cssText = [
    'flex:0 0 auto',
    `background:${c.ctaBg}`,
    `color:${c.ctaText}`,
    'font-size:10px',
    'font-weight:700',
    'letter-spacing:0.06em',
    'padding:6px 12px',
    // A true pill, matching every other CTA in the game.
    'border-radius:96px',
  ].join(';');

  text.appendChild(headline);
  text.appendChild(subline);
  a.appendChild(logo);
  a.appendChild(text);
  a.appendChild(cta);
  return a;
}

export function showAd(): void {
  if (!root || visible) return;
  visible = true;
  root.dataset.hidden = 'false';
}

export function hideAd(): void {
  if (!root || !visible) return;
  visible = false;
  root.dataset.hidden = 'true';
}

export function setAdVisible(v: boolean): void {
  if (v) showAd();
  else hideAd();
}

/**
 * Vertical space the banner occupies, in REFERENCE UNITS, for scenes that must
 * keep content clear of it. Returns 0 when the slot is disabled, so removing
 * ads reclaims the space automatically rather than leaving a hole.
 */
export function adReservedRef(vp: Viewport): number {
  if (!AD.enabled || !root) return 0;
  // Measured from the live element so a notched phone's safe-area inset is
  // included rather than guessed at.
  const cssHeight = root.offsetHeight || AD.height + 12;
  return cssHeight / vp.scale;
}

/**
 * Mount a real ad tag. Clears the house creative and hands back the container
 * for an ad SDK to render into.
 *
 *   const el = mountAdCreative();
 *   googletag.cmd.push(() => googletag.display(el.id));
 */
export function mountAdCreative(): HTMLElement | null {
  if (!creative) return null;
  creative.replaceChildren();
  return creative;
}
