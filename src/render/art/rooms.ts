/**
 * ══════════════════════════════════════════════════════════════════════════
 *  ROOMS — the walls. Which are not walls; they are ROOM SETS.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURE THIS PREVENTS, and it is the biggest one in the render layer:
 *
 *   PER-CELL WALL TILES.
 *
 * The obvious implementation of a maze is a wall sprite drawn once per blocked
 * cell. It is wrong here for two independent reasons, either of which alone
 * would be enough.
 *
 *   (a) IT LOOKS LIKE A NEON ARCADE. A grid of identical tiles is the single
 *       strongest visual signature of the 1980 maze game this borrows its
 *       mechanics from, and it is exactly the read this game is escaping. A
 *       store is not a grid of bricks. It is a set of ROOMS.
 *
 *   (b) IT MAKES DEPARTMENT LABELS IMPOSSIBLE. No single 40-unit cell is big
 *       enough to hold the word LIVING ROOM at any legible size. So a per-cell
 *       renderer cannot put a department name on a wall at all, and the entire
 *       "this is an IKEA store, and you are in the bedroom bit" layer of the
 *       game is unavailable — not hard, unavailable.
 *
 * So walls are REGIONS, merged from adjacent wall cells AT BAKE TIME by the
 * floor builder, and this module draws one region as one object. A region is a
 * room. It gets a flat tint, an inset keyline, at most one plan-view furniture
 * glyph, an aisle chip, and — if it is an anchor region — its department's name
 * painted along its long axis.
 *
 * TWO RULES THAT LOOK LIKE POLISH AND ARE NOT:
 *
 *   NOTHING UNDER cell * 1.6 GETS A GLYPH. A sofa drawn into a 26-pixel stub is
 *   noise, and noise on a wall is actively worse than a plain colour block:
 *   during a chase the eye keeps trying to resolve it, which costs attention
 *   that is being spent on not dying. A plain block costs nothing.
 *
 *   LABELS ARE SMALL, WIDE AND LOW-CONTRAST. TYPE.labelXs at TRACKING.signage in
 *   COLORS.deptLabel. That combination reads as PAINTED ON THE WALL — which is
 *   what it is — and the eye filters it out during a chase exactly the way it
 *   filters out real wayfinding. Set it bigger or darker and it becomes UI
 *   competing with the game.
 *
 * The keyline colour is DERIVED — mix(dept.tint, COLORS.planInk, 0.55) — and
 * never stored in theme.ts. One derived line per tint is one fewer value that
 * can drift out of step with the tint it belongs to.
 */

import type { Department, DeptGlyph } from '../../core/types';
import { BORDER, COLORS, SPACE, TRACKING, TYPE } from '../../config/theme';
import { mix } from '../../core/math';
import { drawTracked, measureTracked, strokeInset } from '../ui';

const TAU = Math.PI * 2;

/** Below this, in multiples of a cell, a region gets a tint and nothing else. */
const GLYPH_MIN_CELLS = 1.6;

/**
 * How far a department name may be horizontally compressed before it stops
 * being type and starts being texture. Below this the label is dropped
 * entirely rather than drawn illegibly — see drawRoomSet.
 */
const LABEL_MIN_SQUEEZE = 0.78;

// ─── Derived colour ─────────────────────────────────────────────────────────


/**
 * Memoised per tint. There are sixteen departments, so this map reaches sixteen
 * entries and never grows again — which matters because drawRoomSet runs inside
 * the floor bake for every region on the plan and string concatenation in that
 * loop would be the only garbage the bake produces.
 */
const keylines = new Map<string, string>();

function keylineFor(tint: string): string {
  const hit = keylines.get(tint);
  if (hit !== undefined) return hit;
  const v = mix(tint, COLORS.planInk, 0.55);
  keylines.set(tint, v);
  return v;
}

// ─── One region ─────────────────────────────────────────────────────────────

/**
 * Draw one merged wall region as a room set.
 *
 * `isAnchor` marks the one region per department that carries the name — every
 * region carrying it would turn the plan into a word search.
 * `aisleNo` of 0 or less suppresses the chip.
 */
export function drawRoomSet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  dept: Department,
  cell: number,
  isAnchor: boolean,
  aisleNo: number,
): void {
  const key = keylineFor(dept.tint);
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  const tall = h > w;

  // 1. Flat tint. fillRect — a room set has SQUARE CORNERS.
  ctx.fillStyle = dept.tint;
  ctx.fillRect(x, y, w, h);

  // 2. Keyline INSIDE, so two abutting regions stay two regions.
  strokeInset(ctx, x, y, w, h, key, BORDER.hairline);

  const glyphed = short >= cell * GLYPH_MIN_CELLS;

  /**
   * A label is drawn only if it can be READ.
   *
   * drawTracked will squeeze a string to whatever width it is given, which
   * means a room set can always be made to "fit" its department name — and at
   * a 40-unit cell, "LIVING ROOM" in a 2x2 region squeezes to about a third of
   * its natural width, which is not a label, it is a smear that also collides
   * with the furniture glyph. Worse, it is the kind of wrong that looks
   * deliberate: nobody reading the code sees a bug, they see a maxWidth being
   * respected.
   *
   * So the same rule the glyph already has applies here — if there is not room
   * to do it properly, do not do it at all. The department is still legible
   * from its tint, its glyph, and the masthead, which names the department the
   * player is actually standing in at full UI weight.
   */
  const labelWidth = isAnchor
    ? measureTracked(ctx, dept.short, TYPE.labelXs, TRACKING.signage, 'display')
    : 0;
  const labelBudget = long - SPACE.l * 2 - (glyphed ? long * 0.34 : 0);
  /**
   * A label needs a ROOM, not a strip. A one-cell-wide region is a pier or a
   * shelf end, and a department name laid along it overhangs the corridor on
   * both sides — which reads as a rendering fault rather than as signage, since
   * nothing else in the plan spills outside its own block. So the short edge
   * has to clear the same bar the furniture glyph does before a name is even
   * considered.
   */
  const labelled =
    isAnchor &&
    glyphed &&
    labelWidth > 0 &&
    labelBudget / labelWidth >= LABEL_MIN_SQUEEZE;

  // 3. ONE glyph, sized off the SHORT edge so it can never overflow the region.
  if (glyphed) {
    const size = short * 0.5;
    // Shift off centre only when a label shares the region, and shift along the
    // LONG axis so the two never collide however elongated the room is.
    const off = labelled ? long * 0.16 : 0;
    drawPlanGlyph(
      ctx,
      x + w / 2 - (tall ? 0 : off),
      y + h / 2 - (tall ? off : 0),
      size,
      dept.glyph,
      key,
    );
  }

  // 4. The department name, on anchors only, along the long axis.
  if (labelled) {
    const size = TYPE.labelXs;
    const maxW = labelBudget;
    const off = glyphed ? long * 0.24 : 0;
    ctx.save();
    if (tall) {
      // Rotated to read bottom-to-top, the way a sign painted on a tall pier is.
      ctx.translate(x + w / 2, y + h / 2 + off);
      ctx.rotate(-Math.PI / 2);
      drawTracked(ctx, dept.short, 0, 0, size, TRACKING.signage, COLORS.deptLabel, 'display', maxW);
    } else {
      drawTracked(
        ctx,
        dept.short,
        x + w / 2 + off,
        y + h / 2,
        size,
        TRACKING.signage,
        COLORS.deptLabel,
        'display',
        maxW,
      );
    }
    ctx.restore();
  }

  // 5. The aisle chip.
  //
  // A small yellow square with near-black digits, one keyline in from the
  // top-left corner. This one detail does more "you are standing in an IKEA"
  // work than the furniture glyph does — it is the thing you actually read off a
  // real end-of-aisle — and it costs one fillRect and two glyphs.
  if (aisleNo > 0) {
    const chip = Math.min(cell * 0.42, short - BORDER.hairline * 4);
    if (chip > cell * 0.2) {
      const cx = x + BORDER.hairline;
      const cy = y + BORDER.hairline;
      ctx.fillStyle = COLORS.aisleChip;
      ctx.fillRect(cx, cy, chip, chip);
      drawTracked(
        ctx,
        String(aisleNo),
        cx + chip / 2,
        cy + chip / 2,
        chip * 0.6,
        TRACKING.tight,
        COLORS.aisleChipText,
        'display',
        chip * 0.86,
      );
    }
  }
}

// ─── Plan-view furniture ────────────────────────────────────────────────────

/**
 * All sixteen DeptGlyph variants as STROKE-ONLY line drawings in a normalised
 * -0.5..0.5 box, every one at most eight path operations.
 *
 * Stroke-only and eight-ops are the same constraint wearing two hats: these are
 * ARCHITECT'S PLAN SYMBOLS, not illustrations. A filled shape at this size is a
 * blob; a detailed one is a smear; and either would compete with the tealights
 * the player is steering toward. A plan symbol is meant to be recognised, not
 * looked at.
 *
 * Line width is set in normalised units AFTER the scale, so a glyph drawn at 30
 * units and one drawn at 90 have proportionally identical weight — an absolute
 * width would make small rooms look drawn with a marker pen.
 */
export function drawPlanGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  glyph: DeptGlyph,
  color: string,
): void {
  if (size <= 0) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size, size);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.055;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();

  switch (glyph) {
    case 'sofa':
      ctx.rect(-0.44, -0.24, 0.88, 0.48);
      ctx.moveTo(-0.44, 0.02);
      ctx.lineTo(0.44, 0.02);
      ctx.moveTo(-0.2, 0.02);
      ctx.lineTo(-0.2, 0.24);
      ctx.moveTo(0.2, 0.02);
      ctx.lineTo(0.2, 0.24);
      break;

    case 'shelf':
      ctx.rect(-0.4, -0.44, 0.8, 0.88);
      ctx.moveTo(-0.4, -0.15);
      ctx.lineTo(0.4, -0.15);
      ctx.moveTo(-0.4, 0.15);
      ctx.lineTo(0.4, 0.15);
      ctx.moveTo(0, -0.44);
      ctx.lineTo(0, 0.44);
      break;

    case 'desk':
      ctx.moveTo(-0.46, -0.16);
      ctx.lineTo(0.46, -0.16);
      ctx.rect(-0.44, -0.16, 0.34, 0.24);
      ctx.moveTo(-0.42, -0.16);
      ctx.lineTo(-0.42, 0.3);
      ctx.moveTo(0.42, -0.16);
      ctx.lineTo(0.42, 0.3);
      break;

    case 'counter':
      ctx.rect(-0.46, -0.2, 0.92, 0.4);
      // moveTo before every arc that is not the first op in the path: without
      // it, arc() draws a connecting line from the previous subpath's start and
      // the hob grows a tail across the worktop.
      ctx.moveTo(-0.09, 0);
      ctx.arc(-0.2, 0, 0.11, 0, TAU);
      ctx.moveTo(0.12, -0.2);
      ctx.lineTo(0.12, 0.2);
      ctx.moveTo(0.3, -0.08);
      ctx.lineTo(0.42, -0.08);
      break;

    case 'table':
      // Three chairs, not four: the fourth costs two ops for a symmetry nobody
      // reads, and the asymmetric set is how a plan drawing actually looks.
      ctx.rect(-0.3, -0.3, 0.6, 0.6);
      ctx.moveTo(-0.16, -0.44);
      ctx.lineTo(0.16, -0.44);
      ctx.moveTo(-0.16, 0.44);
      ctx.lineTo(0.16, 0.44);
      ctx.moveTo(-0.44, -0.16);
      ctx.lineTo(-0.44, 0.16);
      break;

    case 'bed':
      ctx.rect(-0.32, -0.44, 0.64, 0.88);
      ctx.moveTo(-0.32, -0.18);
      ctx.lineTo(0.32, -0.18);
      ctx.rect(-0.24, -0.4, 0.48, 0.18);
      break;

    case 'cot':
      ctx.rect(-0.26, -0.34, 0.52, 0.68);
      ctx.moveTo(-0.09, -0.34);
      ctx.lineTo(-0.09, 0.34);
      ctx.moveTo(0.09, -0.34);
      ctx.lineTo(0.09, 0.34);
      break;

    case 'plate':
      ctx.arc(0, 0, 0.42, 0, TAU);
      ctx.moveTo(0.26, 0);
      ctx.arc(0, 0, 0.26, 0, TAU);
      break;

    case 'pan':
      ctx.arc(-0.08, 0, 0.3, 0, TAU);
      ctx.moveTo(0.22, 0);
      ctx.lineTo(0.46, 0);
      ctx.moveTo(0.05, 0);
      ctx.arc(-0.08, 0, 0.13, 0, TAU);
      break;

    case 'fabric':
      // A bolt of cloth: two waves, drawn as flat zigzags because a real bezier
      // wave at 20 units is a straight line with a wobble — and two is the op
      // budget, which is also as many as resolve at this size.
      for (let i = 0; i < 2; i++) {
        const y = -0.16 + i * 0.32;
        ctx.moveTo(-0.44, y);
        ctx.lineTo(-0.15, y + 0.12);
        ctx.lineTo(0.15, y - 0.12);
        ctx.lineTo(0.44, y);
      }
      break;

    case 'duvet':
      ctx.rect(-0.36, -0.4, 0.72, 0.8);
      ctx.moveTo(0.36, -0.4);
      ctx.lineTo(0.06, -0.4);
      ctx.lineTo(0.36, -0.1);
      ctx.closePath();
      ctx.moveTo(-0.36, 0.14);
      ctx.lineTo(0.36, 0.14);
      break;

    case 'rug':
      ctx.rect(-0.44, -0.3, 0.88, 0.6);
      ctx.rect(-0.34, -0.2, 0.68, 0.4);
      ctx.moveTo(-0.44, -0.38);
      ctx.lineTo(0.44, -0.38);
      ctx.moveTo(-0.44, 0.38);
      ctx.lineTo(0.44, 0.38);
      break;

    case 'basin':
      ctx.arc(0, 0.04, 0.32, 0, TAU);
      ctx.moveTo(0.09, 0.04);
      ctx.arc(0, 0.04, 0.09, 0, TAU);
      ctx.moveTo(0, -0.28);
      ctx.lineTo(0, -0.44);
      ctx.lineTo(0.16, -0.44);
      break;

    case 'box':
      ctx.rect(-0.36, -0.3, 0.72, 0.6);
      ctx.moveTo(-0.36, -0.1);
      ctx.lineTo(0.36, -0.1);
      ctx.moveTo(-0.12, 0.02);
      ctx.lineTo(0.12, 0.02);
      break;

    case 'lamp':
      ctx.moveTo(-0.3, -0.06);
      ctx.lineTo(-0.18, -0.34);
      ctx.lineTo(0.18, -0.34);
      ctx.lineTo(0.3, -0.06);
      ctx.closePath();
      ctx.moveTo(0, -0.06);
      ctx.lineTo(0, 0.34);
      break;

    default:
      // 'frame' — a picture, plan-view: a rectangle inside a rectangle.
      ctx.rect(-0.36, -0.42, 0.72, 0.84);
      ctx.rect(-0.24, -0.3, 0.48, 0.6);
      break;
  }

  ctx.stroke();
  ctx.restore();
}

// ─── Floor 3: racking ───────────────────────────────────────────────────────

/**
 * The Self-Serve Furniture Area, which is a WAREHOUSE and must read as a
 * different building from the first frame — because it is one.
 *
 * NO TINTS. NO FURNITURE GLYPHS. NO DEPARTMENT NAMES. Grey steel racking with
 * two heavy uprights, three shelf lines, and a LARGE yellow aisle numeral where
 * a room set would have had a name. That inversion is the whole point: on the
 * first two floors you navigate by department colour, and here you navigate by
 * number, exactly as the real store forces you to. Giving this floor the same
 * tinted room sets in a colder palette would be a reskin of floor one; giving it
 * different furniture would be the same building with different sofas. Removing
 * the entire visual language and replacing it with steel and numerals is what
 * makes the third floor land as an arrival.
 */
export function drawRacking(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cell: number,
  aisleNo: number,
): void {
  const tall = h > w;
  const long = tall ? h : w;
  const short = tall ? w : h;

  ctx.fillStyle = COLORS.racking;
  ctx.fillRect(x, y, w, h);

  // Two heavy uprights, at the ends of the run. A bay of racking is defined by
  // its uprights; without them this is a grey rectangle.
  const post = Math.min(cell * 0.22, long * 0.18);
  ctx.fillStyle = COLORS.rackingDark;
  if (tall) {
    ctx.fillRect(x, y, w, post);
    ctx.fillRect(x, y + h - post, w, post);
  } else {
    ctx.fillRect(x, y, post, h);
    ctx.fillRect(x + w - post, y, post, h);
  }

  // Three shelf lines along the run.
  ctx.strokeStyle = COLORS.rackingDark;
  ctx.lineWidth = Math.max(1, short * 0.045);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    if (tall) {
      const lx = x + w * t;
      ctx.moveTo(lx, y + post);
      ctx.lineTo(lx, y + h - post);
    } else {
      const ly = y + h * t;
      ctx.moveTo(x + post, ly);
      ctx.lineTo(x + w - post, ly);
    }
  }
  ctx.stroke();
  ctx.lineCap = 'round';

  if (aisleNo <= 0 || long < cell * 2) return;

  const size = Math.min(short * 0.8, cell * 0.9);
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  if (tall) ctx.rotate(-Math.PI / 2);
  drawTracked(ctx, String(aisleNo), 0, 0, size, TRACKING.tight, COLORS.rackingNumber, 'display', long - SPACE.s * 2);
  ctx.restore();
}

/**
 * A plain wall block: the room sets that are not carrying a department.
 *
 * THE FAILURE THIS PREVENTS is the one the first Pac-Man build shipped with.
 * Give all twenty-four wall regions their own department tint, furniture glyph
 * and yellow aisle chip and the plan stops reading as a maze: twenty-four
 * pastel blocks with twenty-four numbered tags is confetti, and the player
 * cannot see the corridor shape — which in this genre is the ONLY thing they
 * need to see, because the corridor shape is the route.
 *
 * So the plan says one thing loudly and a few things quietly. Most regions are
 * this: one neutral fixture colour, one keyline, nothing else. The handful of
 * regions big enough to hold a name keep the full treatment, and because they
 * are now the only coloured things on the plan they actually get looked at.
 */
export function drawPlainWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  ctx.fillStyle = COLORS.racking;
  ctx.fillRect(x, y, w, h);
  strokeInset(ctx, x, y, w, h, COLORS.rackingDark, BORDER.hairline);
}
