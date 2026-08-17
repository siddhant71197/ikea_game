/**
 * ══════════════════════════════════════════════════════════════════════════
 *  ACTORS — the trolley and the four chasers, drawn origin-centred.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURES THIS PREVENTS.
 *
 * 1. "PAC-MAN IN IKEA COLOURS". A yellow wedge with a mouth is Pac-Man wearing a
 *    brand's palette, which is the exact thing this game is trying not to be.
 *    The THREE BLUE CHORDS across the wedge are what fix it: they are the basket
 *    bars of a shopping trolley seen from above, and they are NOT decoration —
 *    without them, on a shut-mouth frame, the player is a plain yellow circle.
 *    With them it is a trolley, and the mouth is the open end of the basket. One
 *    silhouette, satisfying the genre and the brand, with no compromise on
 *    either. Delete the bars to "clean it up" and you delete the entire idea.
 *
 * 2. THE UNREADABLE HEADING. On shut-mouth frames the wedge IS a circle, and a
 *    circle has no facing. The blue HANDLE BAR at -X is therefore load-bearing,
 *    not trim: it is the only thing telling the player which way they are
 *    pointing during the ~40% of the chomp cycle when the mouth is nearly shut.
 *
 * 3. THE SPRITE-TABLE EXPLOSION. The trolley is baked facing +X at four mouth
 *    phases and rotated at draw time. Baking four directions as well would be 16
 *    sprites carrying information one ctx.rotate already carries exactly. Same
 *    argument, harder, for chaser eyes: those are drawn LIVE (four arcs) because
 *    baking them per direction would turn an 8-sprite chaser table into 32.
 *
 * 4. THE FOUR-SILHOUETTE MISTAKE. All four chasers share ONE dome-and-scalloped-
 *    hem chassis; only the chest glyph differs. Pac-Man's ghosts are legible in
 *    peripheral vision precisely because they share an outline — the player
 *    answers "is that a chaser?" before "which one?", and the FIRST read is the
 *    one that keeps them alive. Four bespoke shapes at a 26-CSS-pixel cell
 *    spend that read to buy a detail nobody looks at twice.
 *
 * 5. THE OUTLINED CHEST ICON. Chest glyphs are FLAT FILLS, never strokes. A
 *    1.5-unit outline inside a 20-unit icon at 26 CSS px is mud — the counters
 *    close up and the whole badge reads as a grey smudge.
 */

import type { ChaserGlyph, Dir } from '../../core/types';
import { DIR_X, DIR_Y } from '../../core/types';
import { COLORS } from '../../config/theme';

const TAU = Math.PI * 2;

// ─── Trolley ────────────────────────────────────────────────────────────────

/** Widest half-angle of the mouth, radians. ~35 degrees, Pac-Man's own. */
const MOUTH_MAX = 0.62;

/** Basket bar positions as a fraction of r, measured along the facing axis. */
const BAR_X = [-0.42, -0.08, 0.26] as const;

/**
 * The player, facing +X. `mouth` is 0 (shut) to 1 (widest).
 *
 * The caller supplies direction as a ctx.rotate and the heavy-cart lean as a
 * small ctx.rotate on top of it (see drawTrolleyLoad); neither is baked.
 */
export function drawTrolley(ctx: CanvasRenderingContext2D, r: number, mouth: number): void {
  const a = MOUTH_MAX * (mouth < 0 ? 0 : mouth > 1 ? 1 : mouth);

  // The handle first, so the basket overlaps it and it reads as being BEHIND
  // the trolley rather than stuck to it.
  ctx.strokeStyle = COLORS.trolleyFrame;
  ctx.lineWidth = r * 0.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-r * 1.02, -r * 0.5);
  ctx.lineTo(-r * 1.02, r * 0.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r * 1.02, 0);
  ctx.lineTo(-r * 0.72, 0);
  ctx.stroke();

  // The wedge.
  ctx.fillStyle = COLORS.trolleyBody;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, r, a, TAU - a);
  ctx.closePath();
  ctx.fill();

  // The bars. Clipped to the wedge so they stop dead at the mouth instead of
  // hanging in the gap, which would read as whiskers.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, r, a, TAU - a);
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = COLORS.trolleyFrame;
  ctx.lineWidth = r * 0.13;
  ctx.lineCap = 'butt';
  for (let i = 0; i < BAR_X.length; i++) {
    const x = BAR_X[i]! * r;
    ctx.beginPath();
    ctx.moveTo(x, -r);
    ctx.lineTo(x, r);
    ctx.stroke();
  }
  ctx.restore();
  ctx.lineCap = 'round';
}

/**
 * 0..3 flat-pack boxes stacked in the basket, composited OVER the trolley.
 *
 * The caller additionally applies a backward tilt of -0.06 * weight radians
 * about the trolley centre. That tilt is the whole point of this function: the
 * player has to SEE that they are heavy — a laden trolley leaning back on its
 * handle — without ever having to read the weight meter in the HUD. A number
 * that only lives in the HUD is a number that gets noticed after the collision.
 */
export function drawTrolleyLoad(ctx: CanvasRenderingContext2D, r: number, boxes: number): void {
  const n = boxes < 0 ? 0 : boxes > 3 ? 3 : Math.floor(boxes);
  if (n === 0) return;

  const bw = r * 0.86;
  const bh = r * 0.3;
  ctx.lineWidth = r * 0.06;
  ctx.strokeStyle = COLORS.trolleyLoadEdge;

  for (let i = 0; i < n; i++) {
    // Stack from the basket floor upward, each one shifted back a little so the
    // pile reads as a pile and not as one tall box.
    const y = r * 0.34 - i * bh * 1.08;
    const x = -bw / 2 - i * r * 0.05;
    ctx.fillStyle = COLORS.trolleyLoad;
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeRect(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, bw - ctx.lineWidth, bh - ctx.lineWidth);
  }
}

// ─── The one chassis ────────────────────────────────────────────────────────

/** Number of scallops along the hem. Four reads at 26 CSS px; six turns to fur. */
const SCALLOPS = 4;

/**
 * The shared outline: a dome over a scalloped hem, origin-centred, `r` being the
 * half-width. `hemPhase` 0 or 1 swaps the scallops between bulging down and
 * bulging up — two frames is the entire walk cycle, and at this size a third
 * would be invisible.
 */
function chassisPath(ctx: CanvasRenderingContext2D, r: number, hemPhase: number): void {
  const w = r * 0.92;
  const domeY = -r * 0.08;
  const hemY = r * 0.66;
  const bump = r * 0.16 * (hemPhase === 0 ? 1 : -1);
  const step = (w * 2) / SCALLOPS;

  ctx.beginPath();
  ctx.arc(0, domeY, w, Math.PI, 0);
  ctx.lineTo(w, hemY);
  for (let i = 0; i < SCALLOPS; i++) {
    const x0 = w - i * step;
    const x1 = x0 - step;
    ctx.quadraticCurveTo(
      (x0 + x1) / 2,
      hemY + (i % 2 === 0 ? bump : -bump),
      x1,
      hemY,
    );
  }
  ctx.closePath();
}

// ─── Chest glyphs ───────────────────────────────────────────────────────────

/**
 * Flat fills only. Each one sits in a box of about 0.9r centred on (0, 0.06r),
 * which is the dome's optical centre rather than its geometric one.
 */
function chestGlyph(ctx: CanvasRenderingContext2D, r: number, glyph: ChaserGlyph): void {
  const cy = r * 0.06;
  switch (glyph) {
    case 'basket': {
      // A trolley basket in profile: a trapezoid, wider at the top.
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, cy - r * 0.2);
      ctx.lineTo(r * 0.4, cy - r * 0.2);
      ctx.lineTo(r * 0.28, cy + r * 0.22);
      ctx.lineTo(-r * 0.28, cy + r * 0.22);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'crate': {
      // A restocking crate: a box with a hand-slot in the top edge. Drawn as
      // three fills that leave the slot EMPTY, never as a fill plus a
      // clearRect — clearRect punches through the chaser's body as well and
      // would show the floor through its chest.
      ctx.fillRect(-r * 0.36, cy - r * 0.22, r * 0.24, r * 0.14);
      ctx.fillRect(r * 0.12, cy - r * 0.22, r * 0.24, r * 0.14);
      ctx.fillRect(-r * 0.36, cy - r * 0.08, r * 0.72, r * 0.3);
      break;
    }
    case 'queue': {
      // Three bodies in a line. Squares, not circles: at 26 CSS px a circle and
      // a square are the same blob, and squares cost one op each.
      const s = r * 0.2;
      ctx.fillRect(-r * 0.42, cy - s / 2, s, s);
      ctx.fillRect(-s / 2, cy - s / 2, s, s);
      ctx.fillRect(r * 0.22, cy - s / 2, s, s);
      break;
    }
    default: {
      // The Shortcut sign's arrow. Solid, because an outlined chevron at this
      // size is two grey hairs and a gap.
      ctx.beginPath();
      ctx.moveTo(-r * 0.34, cy - r * 0.24);
      ctx.lineTo(r * 0.06, cy - r * 0.24);
      ctx.lineTo(r * 0.4, cy);
      ctx.lineTo(r * 0.06, cy + r * 0.24);
      ctx.lineTo(-r * 0.34, cy + r * 0.24);
      ctx.lineTo(-r * 0.06, cy);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }
}

// ─── Chasers ────────────────────────────────────────────────────────────────

/**
 * One chaser. `body` and `trim` come from CHASERS in theme.ts, so this function
 * never names a colour and the four are one bake loop rather than four bakes.
 */
export function drawChaser(
  ctx: CanvasRenderingContext2D,
  r: number,
  body: string,
  trim: string,
  glyph: ChaserGlyph,
  hemPhase: number,
): void {
  ctx.fillStyle = body;
  chassisPath(ctx, r, hemPhase);
  ctx.fill();

  ctx.fillStyle = trim;
  chestGlyph(ctx, r, glyph);
}

/**
 * Eyes, drawn LIVE over a baked chassis — four arcs, twice.
 *
 * The pupils are offset toward the direction of travel. Two arcs, moved by a
 * fraction of a unit, and the chaser stops being a shape near you and starts
 * being a shape COMING FOR YOU. It is the cheapest legibility win in the medium
 * and the reason baking eyes into the body sprite would be a bad trade even if
 * the sprite count were free.
 */
export function drawChaserEyes(ctx: CanvasRenderingContext2D, r: number, dir: Dir): void {
  const ex = r * 0.34;
  const ey = -r * 0.14;
  const er = r * 0.28;
  const pr = r * 0.14;
  const px = (DIR_X[dir] ?? 0) * er * 0.44;
  const py = (DIR_Y[dir] ?? 0) * er * 0.44;

  ctx.fillStyle = COLORS.eyeWhite;
  ctx.beginPath();
  ctx.arc(-ex, ey, er, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ex, ey, er, 0, TAU);
  ctx.fill();

  ctx.fillStyle = COLORS.eyePupil;
  ctx.beginPath();
  ctx.arc(-ex + px, ey + py, pr, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ex + px, ey + py, pr, 0, TAU);
  ctx.fill();
}

/**
 * The frightened state, and the single best joke in the art.
 *
 * A frightened chaser does not become a blue ghost. It becomes a FRAKTA — the
 * real 71-litre bag is blue with YELLOW HANDLES and a visible woven texture — so
 * the thing chasing you turns into a big blue bag walking away from you. That
 * needs no tutorial, no icon and no copy: everyone who has been in the shop
 * already knows what a blue bag is, and everyone who has not can still see that
 * a bag is not a threat.
 *
 * The handle loops rise off the shoulders, which is why the sprite box is sized
 * off 1.25r and not r.
 */
export function drawChaserFrightened(
  ctx: CanvasRenderingContext2D,
  r: number,
  flashing: boolean,
): void {
  const body = flashing ? COLORS.chaserScaredFlash : COLORS.chaserScared;
  const trim = flashing ? COLORS.chaserScaredFlashTrim : COLORS.chaserScaredTrim;

  // Handles first: they pass BEHIND the bag, which is how a carrier handle
  // actually attaches and is what stops them reading as antennae.
  ctx.strokeStyle = trim;
  ctx.lineWidth = r * 0.11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(-r * 0.42, -r * 0.34, r * 0.28, Math.PI * 0.98, Math.PI * 2.02);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(r * 0.42, -r * 0.34, r * 0.28, Math.PI * 0.98, Math.PI * 2.02);
  ctx.stroke();

  ctx.fillStyle = body;
  chassisPath(ctx, r, 0);
  ctx.fill();

  // The weave. Clipped to the bag, five strokes, one direction — a full
  // cross-hatch at this size fills in solid and just darkens the bag.
  ctx.save();
  chassisPath(ctx, r, 0);
  ctx.clip();
  ctx.strokeStyle = COLORS.fraktaWeave;
  ctx.lineWidth = r * 0.07;
  ctx.lineCap = 'butt';
  for (let i = -2; i <= 2; i++) {
    const x = i * r * 0.42;
    ctx.beginPath();
    ctx.moveTo(x - r, -r);
    ctx.lineTo(x + r, r);
    ctx.stroke();
  }
  ctx.restore();
  ctx.lineCap = 'round';

  // The two dots that keep it reading as a character rather than as scenery.
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.arc(-r * 0.3, r * 0.02, r * 0.12, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(r * 0.3, r * 0.02, r * 0.12, 0, TAU);
  ctx.fill();
}

/**
 * Eaten: eyes only, heading back to the den. Nothing else is drawn — the absence
 * of a body IS the state, and any ghost of an outline would make a harmless
 * pair of eyes read as a chaser the player must still avoid.
 */
export function drawChaserEaten(ctx: CanvasRenderingContext2D, r: number, dir: Dir): void {
  drawChaserEyes(ctx, r * 1.05, dir);
}
