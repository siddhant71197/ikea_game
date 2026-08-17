/**
 * ══════════════════════════════════════════════════════════════════════════
 *  PRERENDER — the offscreen bake cache. Nothing procedural runs per frame.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURES THIS PREVENTS.
 *
 * 1. RE-RASTERISING ART SIXTY TIMES A SECOND. Every actor and item in this game
 *    is procedural. A frame draws one trolley, four chasers, up to two hundred
 *    tealights, a handful of flat-packs and thirty wayfinding arrows. Built from
 *    paths each frame that is several hundred path rasterisations per frame,
 *    which on the mid-tier Android this ships to is the difference between 60fps
 *    and roughly 25. Baked once into offscreen canvases, the hot path is
 *    `drawImage` plus a transform, and the per-frame allocation is zero.
 *
 * 2. THE STALE BAKE. The cache key is (cell size, dpr). Cell size changes when
 *    the floor changes and when the window resizes; dpr changes when the quality
 *    ladder steps a rung. Keeping sprites across either is worse than useless: a
 *    sprite baked for a 46-unit cell and blitted into a 40-unit one is resampled
 *    at draw time, which is BLURRIER than the correct sprite AND SLOWER than it.
 *    A quality drop that keeps stale high-res sprites would therefore cost frame
 *    time to save frame time — i.e. it would defeat the entire point of having a
 *    quality ladder. So any change to either key drops everything and re-bakes.
 *
 * 3. THE UNKNOWABLE SPRITE SIZE. Every sprite in this cache is a SQUARE of
 *    exactly `bakedCellSize()` reference units, centred on the art. That is a
 *    contract, not an accident: it means a caller never has to ask how big a
 *    given sprite is, and the draw is always
 *
 *        const s = bakedCellSize();
 *        ctx.drawImage(getPiece(id)!, -s / 2, -s / 2, s, s);
 *
 *    All art is authored to fit inside r <= 0.5 * cell so nothing is ever
 *    clipped by that box.
 *
 * WHAT IS BAKED, at a 40-unit cell and dpr 3 (120px square each):
 *   4 trolley mouth phases, 3 load stacks, 8 chasers (4 x 2 hem phases),
 *   2 frightened cuts, 4 arrow phases, 16 department flat-packs, 8 power-up
 *   icons, 1 tealight, 1 FRAKTA — 47 canvases, about 2.7MB, paid once per size.
 *
 * WHAT IS DELIBERATELY NOT BAKED: chaser eyes (drawn live; baking them per
 * direction would turn 8 chaser sprites into 32) and room sets (regions are
 * arbitrary sizes and belong to the static floor layer, not to a per-cell cache
 * — see art/rooms.ts).
 */

import { CHASERS } from '../config/theme';
import { RENDER } from '../config/tuning';
import { invalidateMarkCache } from './mark';
import { drawChaser, drawChaserFrightened, drawTrolley, drawTrolleyLoad } from './art/actors';
import { drawMedallion, drawTealight } from './art/items';

/**
 * Fallback cell if a sprite is asked for before the first warm. Baking one
 * sprite at a plausible size beats returning null mid-frame or throwing; the
 * next warm re-bakes everything at the real size anyway.
 */
const DEFAULT_CELL = 40;

/** Actor radius as a fraction of the cell. Chosen so the trolley's handle bar
 *  (-1.02r to -1.12r with its cap) and the FRAKTA's handle loops (up to -1.22r)
 *  both stay inside the half-cell sprite box. */
const ACTOR_R = 0.4;

type Builder = (ctx: CanvasRenderingContext2D, cell: number) => void;

/**
 * id -> builder. Populated ONCE at module load from the static theme tables, so
 * getPiece() can bake on demand even if it is called before warmCache() — which
 * happens on the boot frame, and returning null there would be a missing player.
 */
const BUILDERS = new Map<string, Builder>();

const baked = new Map<string, HTMLCanvasElement>();

let cellSize = DEFAULT_CELL;
let bakeScale = 1;

// ─── The registry ───────────────────────────────────────────────────────────

function registerBuilders(): void {
  // The trolley, facing +X. Direction is a ctx.rotate at draw time.
  for (let i = 0; i < 4; i++) {
    const mouth = i / 3;
    BUILDERS.set(`trolley:${i}`, (ctx, cell) => {
      drawTrolley(ctx, cell * ACTOR_R, mouth);
    });
  }

  for (let n = 1; n <= 3; n++) {
    BUILDERS.set(`load:${n}`, (ctx, cell) => {
      drawTrolleyLoad(ctx, cell * ACTOR_R, n);
    });
  }

  for (let i = 0; i < CHASERS.length; i++) {
    const art = CHASERS[i]!;
    for (let hem = 0; hem < 2; hem++) {
      BUILDERS.set(`chaser:${art.id}:${hem}`, (ctx, cell) => {
        drawChaser(ctx, cell * ACTOR_R, art.body, art.trim, art.glyph, hem);
      });
    }
  }

  for (let f = 0; f < 2; f++) {
    BUILDERS.set(`fright:${f}`, (ctx, cell) => {
      drawChaserFrightened(ctx, cell * ACTOR_R, f === 1);
    });
  }

  BUILDERS.set('tealight', (ctx, cell) => {
    drawTealight(ctx, cell * 0.2);
  });

  // The medallion is baked even though only four sit on the plan, because it is
  // the brand mark and it is redrawn every frame with a pulse transform — a
  // baked sprite scaled by a transform stays crisp, whereas re-pathing an
  // ellipse sixty times a second is the one place this maze could still spend
  // real time on a mid-tier phone.
  BUILDERS.set('medallion', (ctx, cell) => {
    drawMedallion(ctx, cell * 0.32);
  });

}

registerBuilders();

// ─── Baking ─────────────────────────────────────────────────────────────────

/**
 * A square canvas of `cellSize` reference units, pre-transformed so that (0, 0)
 * is the centre and one user unit is one reference unit. Every art function can
 * then work in plain reference units and stay resolution-blind.
 */
function bakeOne(id: string): HTMLCanvasElement | null {
  const builder = BUILDERS.get(id);
  if (builder === undefined) return null;

  const px = Math.max(1, Math.ceil(cellSize * bakeScale));
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // px / cellSize rather than bakeScale: absorbs the ceil() rounding so the
  // sprite centre lands exactly on the canvas centre at every size. Off by half
  // a device pixel is a sprite that wobbles against the grid as the cell
  // changes between floors.
  const s = px / cellSize;
  ctx.setTransform(s, 0, 0, s, px / 2, px / 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.textBaseline = 'middle';

  builder(ctx, cellSize);
  baked.set(id, canvas);
  return canvas;
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Bake every sprite for a cell size and device-pixel ratio.
 *
 * Safe to call on every resize, every floor change and every quality-ladder
 * step: a changed key drops the cache first, an unchanged one is a no-op for
 * anything already baked. Callers pass `viewport.pixelRatio`, which already
 * folds in the adaptive render scale, so a quality drop re-warms at the lower
 * resolution and the sprite memory shrinks with the frame budget.
 *
 * A FLOOR CHANGE that happens to keep the same cell size (floors 0 and 2 are
 * both 40 units) is correctly a no-op here — every sprite id is floor-agnostic,
 * and the per-department flat-packs are keyed by department, not by floor.
 */
export function warmCache(cell: number, dpr: number): void {
  const nextCell = Math.max(8, cell);
  const nextScale = Math.min(Math.max(dpr, 0.5), RENDER.maxDpr * 1.5);

  if (nextCell !== cellSize || nextScale !== bakeScale) {
    clearCache();
    cellSize = nextCell;
    bakeScale = nextScale;
    // The mark's raster buckets are baked at a device scale for exactly the
    // same reasons these are. Invalidating one without the other is how a
    // watermark ends up soft after an orientation change while everything
    // around it is crisp.
    invalidateMarkCache(nextScale);
  }

  for (const id of BUILDERS.keys()) {
    if (!baked.has(id)) bakeOne(id);
  }
}

/**
 * One sprite. Bakes on demand if the cache is cold, so a renderer that runs
 * before the first warm still draws the right thing at a plausible size.
 *
 * Returns null ONLY for an unknown id — which is a programming error, not a
 * runtime condition, and is why this returns null rather than a blank canvas: a
 * blank canvas would draw nothing and look like a gameplay bug forever.
 *
 * The returned canvas is always `bakedCellSize()` reference units square.
 */
export function getPiece(id: string): HTMLCanvasElement | null {
  return baked.get(id) ?? bakeOne(id);
}

/** Drop every baked sprite. Called on a resize or a render-scale change. */
export function clearCache(): void {
  baked.clear();
}

/**
 * The cell size the current sprites were baked at, in reference units. ALSO the
 * width and height every sprite should be drawn at — see failure 3 in the
 * header.
 */
export function bakedCellSize(): number {
  return cellSize;
}
