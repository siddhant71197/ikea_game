/**
 * ══════════════════════════════════════════════════════════════════════════
 *  UI — text and widget primitives. Immediate mode; no retained widget tree.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURES THIS PREVENTS.
 *
 * 1. TRACKING THAT SILENTLY DOES NOTHING. `ctx.letterSpacing` does not exist on
 *    the Android WebViews this ships to. Set it there and it is ignored — no
 *    error, no warning, just type that is 30% too tight on exactly the devices
 *    that are the majority of the audience and none of the devices anyone tests
 *    on. So drawTracked() advances glyph by glyph. This is not a nice-to-have:
 *    IKEA's type has ONLY weights 400 and 700, so tracking is carrying the
 *    hierarchy that a 500/600/800 ramp would carry elsewhere. Lose tracking and
 *    you lose the hierarchy, and the fix people reach for is an 800 weight —
 *    which does not exist, so the browser synthesises it, and synthetic bold on
 *    Roboto is a visibly smeared outline. Never emit an 800.
 *
 * 2. THE 8px CORNER. IKEA's radius language is pills or squares and nothing
 *    between: buttons are a flat 64px radius (a true pill at every height in
 *    this game), and cards, tiles, panels and plates are 0. An 8px corner is the
 *    single fastest way to make a screen stop looking like IKEA and start
 *    looking like a generic mobile game with a logo on it. fillSquare() is the
 *    default surface here precisely so that reaching for a rounded one is a
 *    conscious act.
 *
 * 3. THE MERGED BLOB. strokeInset() draws the keyline INSIDE the rect — that is
 *    `inset 0 0 0 1px` expressed in Canvas2D. ctx.strokeRect() straddles the
 *    edge, so two abutting surfaces overlap their outer halves and read as one
 *    shape with a thick line through it. On the plan, where room-set regions
 *    share edges everywhere, that turns a floor plan into a blob.
 *
 * 4. THE SHADOW. `shadowBlur` and `ctx.filter` are BANNED in this codebase.
 *    shadowBlur is the worst perf cliff in Canvas2D on mid-tier Android — it
 *    forces an offscreen pass and a separable blur per draw call, which at HUD
 *    scale is the whole frame budget. Independently, IKEA's own design system
 *    bans shadows: the entire system contains exactly ONE (0 4px 16px #0000001a)
 *    and uses `inset 0 0 0 1px` borders for everything else.
 *
 *    THOSE TWO CONSTRAINTS AGREE. That almost never happens. It means the flat
 *    treatment here is not a compromise we made for performance and not a
 *    compromise we made for brand — it is a freebie, correct on both axes at
 *    once. Nobody should "improve" it later by adding a soft drop shadow to make
 *    a card pop: it would cost frames AND be off-brand, and elevation in this
 *    system is a BORDER plus a BACKGROUND STEP, which is free on both axes too.
 */

import { BORDER, COLORS, RADIUS, TRACKING, TYPE, font } from '../config/theme';

// ─── Rects ──────────────────────────────────────────────────────────────────

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function makeRect(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

/**
 * Scenes hit-test the SAME Rect object they drew, which is the whole point of
 * immediate mode: art and touch target cannot drift apart because there is only
 * one of them.
 */
export function hitTest(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

// ─── Text ───────────────────────────────────────────────────────────────────

/** The three cuts in FONTS. There is no fourth, and there is no 800. */
export type TextKind = 'display' | 'body' | 'receipt';

/**
 * Letterspaced text, CENTRED on `x`, middle-baselined on `y`.
 *
 * `tracking` is a fraction of size (see TRACKING in theme.ts) and is applied by
 * hand, glyph by glyph — see failure 1 in the header.
 *
 * `maxWidth` SQUEEZES horizontally rather than clipping or shrinking the size.
 * The field is 720 units wide only at exactly 9:16; on a 20:9 phone it is nearer
 * 576, and a headline authored against 720 runs off both edges there. Squeezing
 * on x alone keeps the cap height — and therefore the type hierarchy — identical
 * across devices, which uniform scaling would not.
 */
export function drawTracked(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  sizePx: number,
  tracking: number,
  color: string,
  kind: TextKind = 'display',
  maxWidth = Infinity,
): void {
  ctx.font = font(kind, sizePx);
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const track = sizePx * tracking;
  let total = 0;
  for (let i = 0; i < text.length; i++) total += ctx.measureText(text[i]!).width + track;
  if (text.length > 0) total -= track;

  const squeeze = total > maxWidth && maxWidth > 0 ? maxWidth / total : 1;
  if (squeeze !== 1) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(squeeze, 1);
    ctx.translate(-x, 0);
  }

  let pen = x - total / 2;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    ctx.fillText(ch, pen, y);
    pen += ctx.measureText(ch).width + track;
  }

  if (squeeze !== 1) ctx.restore();
}

/**
 * Advance width of the same string drawTracked would paint, in reference units.
 * Mutates ctx.font as a side effect — measuring without setting the font is the
 * classic way to size a chip against the PREVIOUS widget's type.
 */
export function measureTracked(
  ctx: CanvasRenderingContext2D,
  text: string,
  sizePx: number,
  tracking: number,
  kind: TextKind = 'display',
): number {
  if (text.length === 0) return 0;
  ctx.font = font(kind, sizePx);
  const track = sizePx * tracking;
  let total = 0;
  for (let i = 0; i < text.length; i++) total += ctx.measureText(text[i]!).width + track;
  return total - track;
}

/**
 * Plain untracked text with an alignment. For running copy and numerals, where
 * per-glyph advance would be pure cost — tracking is for CAPS that have to rhyme
 * with signage, not for a sentence.
 */
export function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  sizePx: number,
  color: string,
  align: CanvasTextAlign = 'left',
  kind: TextKind = 'body',
): void {
  ctx.font = font(kind, sizePx);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.textAlign = 'left';
}

// ─── Surfaces ───────────────────────────────────────────────────────────────

/**
 * THE default surface: a flat fill with SQUARE corners. Named `fillSquare` and
 * not `fillRect` so that the corner language is stated at every call site rather
 * than assumed — see failure 2 in the header.
 */
export function fillSquare(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/**
 * `inset 0 0 0 1px`, in Canvas2D. The path is inset by HALF the line width so
 * the stroke lands entirely inside (x, y, w, h) — see failure 3 in the header.
 */
export function strokeInset(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  width: number = BORDER.hairline,
): void {
  const half = width / 2;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.strokeRect(x + half, y + half, w - width, h - width);
}

/**
 * Full-screen scrim behind modal panels. The alpha rides on globalAlpha rather
 * than an rgba() literal so the colour stays a theme token and a re-skin picks
 * it up — a hardcoded rgba here is a brand-containment failure.
 */
export function drawScrim(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  alpha = 0.62,
): void {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * alpha;
  ctx.fillStyle = COLORS.scrimSolid;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = prev;
}

// ─── Buttons ────────────────────────────────────────────────────────────────

export type ButtonVariant = 'hero' | 'primary' | 'emphasis' | 'secondary' | 'disabled';

/**
 * Pill path. RADIUS.pill is a flat 96 (IKEA ships a flat 64 at web scale, which
 * is this at our 1.5x), clamped to h/2 — at every button height in this game
 * that clamp bites, so every button is a TRUE pill and the flat number never
 * shows itself as a slightly-too-square end cap on a tall button.
 */
function pillPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const r = Math.min(RADIUS.pill, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * One button. Fill, label colour and border are all decided from the variant, so
 * no scene ever names a colour for a control.
 *
 * `pressed` shrinks the surface by 2 reference units and swaps to the variant's
 * pressed token — the cheapest tactile confirmation there is, and it costs no
 * extra draw call.
 *
 * SHAPE: hero / primary / emphasis / secondary are pills. `disabled` is SQUARE,
 * deliberately: a disabled control is not a control, it is a placeholder for
 * one, and the shape says so before the colour does.
 */
export function drawButton(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  label: string,
  variant: ButtonVariant = 'primary',
  pressed = false,
): void {
  const inset = pressed ? 2 : 0;
  const x = rect.x + inset;
  const y = rect.y + inset;
  const w = rect.w - inset * 2;
  const h = rect.h - inset * 2;
  if (w <= 0 || h <= 0) return;

  let fill: string;
  let ink: string;
  let border: string | null = null;

  switch (variant) {
    case 'hero':
      // Yellow surface, #111111 ink: 14.6:1. Blue-on-yellow is banned outright.
      fill = pressed ? COLORS.btnHeroPressed : COLORS.btnHero;
      ink = COLORS.btnHeroText;
      break;
    case 'emphasis':
      fill = pressed ? COLORS.btnEmphasisPressed : COLORS.btnEmphasis;
      ink = COLORS.btnEmphasisText;
      break;
    case 'secondary':
      // White on white without a keyline is nothing at all.
      fill = pressed ? COLORS.btnSecondaryPressed : COLORS.btnSecondary;
      ink = COLORS.btnSecondaryText;
      border = COLORS.btnSecondaryBorder;
      break;
    case 'disabled':
      fill = COLORS.btnDisabled;
      ink = COLORS.btnDisabledText;
      break;
    default:
      fill = pressed ? COLORS.btnPrimaryPressed : COLORS.btnPrimary;
      ink = COLORS.btnPrimaryText;
      break;
  }

  ctx.fillStyle = fill;
  if (variant === 'disabled') {
    ctx.fillRect(x, y, w, h);
  } else {
    pillPath(ctx, x, y, w, h);
    ctx.fill();
    if (border !== null) {
      // Inset by half the line width, for the same reason strokeInset is.
      const bw = BORDER.hairline;
      ctx.strokeStyle = border;
      ctx.lineWidth = bw;
      pillPath(ctx, x + bw / 2, y + bw / 2, w - bw, h - bw);
      ctx.stroke();
    }
  }

  const size = Math.min(TYPE.headingS, h * 0.34);
  drawTracked(
    ctx,
    label,
    x + w / 2,
    y + h / 2,
    size,
    TRACKING.wide,
    ink,
    'display',
    w - TYPE.bodyM * 2,
  );
}

// ─── The D-pad ──────────────────────────────────────────────────────────────

/** Outward unit vector per Dir, for the chevrons. Index 0 (the hub) is unused. */
const PAD_X: readonly number[] = [0, 0, -1, 0, 1];
const PAD_Y: readonly number[] = [0, -1, 0, 1, 0];

/**
 * Draw the D-pad: five squares given in `rects`, indexed by Dir, index 0 the
 * hub. `pressed` is the Dir currently under the thumb, or 0 for none.
 *
 * TAKES PRIMITIVES, NOT A `DPad`. The layering gate forbids `render/` from
 * importing `input/`, and that rule is worth more than the convenience: a
 * renderer that knows about an input class is a renderer that cannot be baked,
 * tested, or reused, and the direction of that dependency is exactly the one
 * that rots first. The play scene owns both and passes the numbers across.
 *
 * SQUARE CORNERS, and not for want of a rounding helper: the corner language
 * here is pills or squares (see failure 2 in the header), and a pad is not a
 * button. Flat, opaque, no alpha, no gradient, no shadow — translucency and a
 * soft outer glow are the two tells that mark an on-screen control as a
 * game-engine default, and `shadowBlur` is banned outright besides.
 *
 * What it should read as: blue pads with yellow arrows and a hairline keyline.
 * Kitchen hardware, not a gamepad.
 */
export function drawDPad(
  ctx: CanvasRenderingContext2D,
  rects: readonly { x: number; y: number; w: number; h: number }[],
  pressed: number,
): void {
  // 1. The hub. Decorative only — it is never hit-tested — so it reads as the
  //    plate the four pads are mounted on rather than as a fifth control.
  const hub = rects[0];
  if (hub !== undefined) fillSquare(ctx, hub.x, hub.y, hub.w, hub.h, COLORS.dpadPlate);

  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';

  for (let d = 1; d <= 4; d++) {
    const r = rects[d];
    if (r === undefined) continue;

    // 2. The pad, and its pressed state. A token swap, not a second draw call.
    fillSquare(ctx, r.x, r.y, r.w, r.h, d === pressed ? COLORS.dpadPadPressed : COLORS.dpadPad);
    strokeInset(ctx, r.x, r.y, r.w, r.h, COLORS.dpadPlate);

    // 3. The chevron: TWO STROKED LINES meeting at an apex that points the way
    //    the pad goes. Stroked rather than filled so the arrow keeps the same
    //    optical weight as the keyline it sits inside, and so the whole glyph
    //    is one path — a filled triangle at this size reads as a blob.
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const ux = PAD_X[d]!;
    const uy = PAD_Y[d]!;
    const reach = r.w * 0.16; // apex and tails, either side of the centre
    const span = r.w * 0.21; // half the chevron's width across the arm
    const bx = cx - ux * reach;
    const by = cy - uy * reach;
    // Perpendicular to the arm, so one branch serves all four directions.
    const px = -uy * span;
    const py = ux * span;

    ctx.strokeStyle = COLORS.dpadChevron;
    ctx.lineWidth = BORDER.hover;
    ctx.beginPath();
    ctx.moveTo(bx + px, by + py);
    ctx.lineTo(cx + ux * reach, cy + uy * reach);
    ctx.lineTo(bx - px, by - py);
    ctx.stroke();
  }
}
