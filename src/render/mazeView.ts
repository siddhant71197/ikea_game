/**
 * ══════════════════════════════════════════════════════════════════════════
 *  MAZE VIEW — the plan, baked into two layers.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents is the obvious implementation. The plan has ~220
 * cells and 96 dots; drawing each one every frame is ~320 draw calls for artwork
 * that does not change, which is a mid-tier Android phone missing its frame
 * budget for nothing at all.
 *
 * So everything static bakes once and the per-frame path is two drawImage calls:
 *
 *   L0  the plan  floor, seams, room sets, keylines, glyphs, department labels,
 *                 aisle chips, the tunnel mouths, the logo watermark
 *   L1  the dots  every tealight, on a transparent ground
 *
 * L1 is the one worth reading twice. Eating a dot is a single clearRect into the
 * baked layer on the frame it happens — after which the per-frame cost of every
 * remaining dot is still one drawImage. Walking the content array each frame is
 * the 96-draw-call version wearing a hat.
 *
 * THE FOUR MEDALLIONS ARE NOT BAKED. They pulse, there are only four, and they
 * are the brand mark — so they are drawn live by the play scene at eight draw
 * calls a frame. Baking something that animates is how you end up re-baking a
 * whole layer sixty times a second.
 *
 * Re-bake on: level change, resize, and a quality-ladder step. A stale bake
 * resampled at draw time is blurrier AND slower than a correct one, which would
 * defeat the point of dropping quality at all.
 */

import type { Department } from '../core/types';
import type { Maze } from '../game/maze';
import type { MazeSource } from '../config/floors';
import { C, F } from '../game/maze';
import { BORDER, COLORS, DEPARTMENTS, WATERMARK_ALPHA } from '../config/theme';
import { drawPlainWall, drawRoomSet } from './art/rooms';
import { drawTealight } from './art/items';
import { drawIkeaMark, markHeight } from './mark';

/** Department lookup by id, built once. Sixteen entries, never grows. */
const DEPT_BY_ID = new Map<string, Department>();
for (let i = 0; i < DEPARTMENTS.length; i++) {
  const d = DEPARTMENTS[i]!;
  DEPT_BY_ID.set(d.id, d);
}

let plan: HTMLCanvasElement | null = null;
let dots: HTMLCanvasElement | null = null;
let dotsCtx: CanvasRenderingContext2D | null = null;

let originX = 0;
let originY = 0;
let planW = 0;
let planH = 0;
let bakedKey = '';

function surface(
  w: number,
  h: number,
  s: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * s));
  canvas.height = Math.max(1, Math.ceil(h * s));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(s, 0, 0, s, 0, 0);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.textBaseline = 'middle';
  return [canvas, ctx];
}

/**
 * Which region of each department carries the name.
 *
 * Labelling every region would give this plan two dozen labels and no legibility
 * at all. Labelling the largest gives it one per department, so the label count
 * matches the store's structure rather than the maze's.
 */
/** Below this, in cells, a region is a fixture and not a room. */
const ROOM_MIN_AREA = 4;

function anchorIndices(def: MazeSource): Set<number> {
  const best = new Map<string, number>();
  for (let i = 0; i < def.rooms.length; i++) {
    const r = def.rooms[i]!;
    const area = r.w * r.h;
    // A one- or two-cell stub is a pier, not a bedroom. Without this floor the
    // maze grows a department for every scrap of wall, and the plan goes back to
    // being twenty-four coloured blocks.
    if (area < ROOM_MIN_AREA) continue;
    const cur = best.get(r.dept);
    if (cur === undefined || area > def.rooms[cur]!.w * def.rooms[cur]!.h) {
      best.set(r.dept, i);
    }
  }
  return new Set(best.values());
}

/**
 * The brand watermark, painted UNDER everything.
 *
 * Baked into the static layer, so it is literally a floor graphic in a shop and
 * costs exactly zero per frame. The alpha ceiling is the load-bearing part:
 * above about 0.12 a watermark stops being texture and becomes an object, the
 * eye starts trying to resolve it, corridor contrast measurably drops, and the
 * game gets harder for a reason no player can see or name.
 */
function paintWatermark(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const span = 240;
  ctx.save();
  ctx.globalAlpha = WATERMARK_ALPHA.pattern;
  for (let y = span * 0.4; y < h; y += span * 1.35) {
    for (let x = span * 0.35; x < w; x += span * 1.15) {
      drawIkeaMark(ctx, x, y, span * 0.62);
    }
  }
  ctx.globalAlpha = WATERMARK_ALPHA.hero;
  drawIkeaMark(ctx, w / 2, h / 2 - markHeight(span) * 0.1, Math.min(w * 0.78, span * 1.6));
  ctx.restore();
}

function bakePlan(maze: Maze, def: MazeSource, s: number): void {
  const made = surface(planW, planH, s);
  if (!made) return;
  const [canvas, ctx] = made;

  // 1. The corridor floor. Light, not dark — this is a floorplan of a shop, and
  //    inverting Pac-Man's dark ground is most of why it reads as one.
  ctx.fillStyle = COLORS.floorShowroom;
  ctx.fillRect(0, 0, planW, planH);

  paintWatermark(ctx, planW, planH);

  // 2. Seams. A faint grid, which real polished-concrete retail floors have, and
  //    which tells the player the maze is on a grid without drawing a wall.
  ctx.strokeStyle = COLORS.floorSeam;
  ctx.lineWidth = BORDER.hairline * 0.5;
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  for (let c = 1; c < maze.cols; c++) {
    const x = c * maze.cell;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, planH);
  }
  for (let r = 1; r < maze.rows; r++) {
    const y = r * maze.cell;
    ctx.moveTo(0, y);
    ctx.lineTo(planW, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // 3. The room sets. REGIONS, not cells — a region is a room, and that is what
  //    makes a department label possible at all.
  const anchors = anchorIndices(def);
  for (let i = 0; i < def.rooms.length; i++) {
    const r = def.rooms[i]!;
    const x = r.x * maze.cell;
    const y = r.y * maze.cell;
    const w = r.w * maze.cell;
    const h = r.h * maze.cell;
    const dept = DEPT_BY_ID.get(r.dept);
    // Only the anchor of each department gets the full treatment. Everything
    // else is a plain fixture block, so the corridor shape stays the loudest
    // thing on the plan.
    if (!dept || !anchors.has(i)) {
      drawPlainWall(ctx, x, y, w, h);
      continue;
    }
    drawRoomSet(ctx, x, y, w, h, dept, maze.cell, true, 8 + i * 2);
  }

  // 4. The tunnel mouths. Painted as a pale threshold across the opening so the
  //    two ends read as the same doorway — without it a player who pops out the
  //    far side reads it as a glitch rather than a shortcut.
  for (let t = 0; t < maze.tile.length; t++) {
    if ((maze.tile[t]! & F.DOORWAY) === 0) continue;
    const col = t % maze.cols;
    const row = (t / maze.cols) | 0;
    ctx.fillStyle = COLORS.alcoveFloor;
    ctx.fillRect(col * maze.cell, row * maze.cell, maze.cell, maze.cell);
    ctx.fillStyle = COLORS.wipe;
    const barW = maze.cell * 0.16;
    const barX = col === 0 ? 0 : maze.cell - barW;
    ctx.fillRect(col * maze.cell + barX, row * maze.cell, barW, maze.cell);
  }

  plan = canvas;
}

function bakeDots(maze: Maze, s: number): void {
  const made = surface(planW, planH, s);
  if (!made) return;
  const [canvas, ctx] = made;
  for (let t = 0; t < maze.content.length; t++) {
    if (maze.content[t] !== C.DOT) continue;
    const col = t % maze.cols;
    const row = (t / maze.cols) | 0;
    ctx.save();
    ctx.translate(col * maze.cell + maze.cell / 2, row * maze.cell + maze.cell / 2);
    drawTealight(ctx, maze.cell * 0.2);
    ctx.restore();
  }
  dots = canvas;
  dotsCtx = ctx;
}

/**
 * Bake both layers. Idempotent for an unchanged (cell, dpr) key, so callers may
 * fire it on every resize without thinking about it.
 */
export function buildMazeView(maze: Maze, def: MazeSource, dpr: number): void {
  const key = `${maze.cell.toFixed(2)}:${dpr.toFixed(2)}`;
  if (key === bakedKey && plan !== null) return;
  bakedKey = key;
  originX = maze.originX;
  originY = maze.originY;
  planW = maze.cols * maze.cell;
  planH = maze.rows * maze.cell;
  bakePlan(maze, def, dpr);
  bakeDots(maze, dpr);
}

export function invalidateMazeView(): void {
  bakedKey = '';
  plan = null;
  dots = null;
  dotsCtx = null;
}

/**
 * Rebuild only the dot layer, keeping the baked plan.
 *
 * This is what a new level needs: the walls are identical (there is one maze),
 * so re-baking the plan would be pure waste at exactly the moment the player is
 * watching an animation.
 */
export function refillDots(maze: Maze, dpr: number): void {
  if (plan === null) return;
  bakeDots(maze, dpr);
}

/**
 * Remove one dot from the baked layer.
 *
 * One clearRect, once, on the frame the player eats it — versus re-baking 96
 * sprites, which is what "just rebuild the layer" would cost 96 times a level.
 */
export function eatDot(maze: Maze, tile: number): void {
  if (!dotsCtx) return;
  const col = tile % maze.cols;
  const row = (tile / maze.cols) | 0;
  dotsCtx.clearRect(col * maze.cell, row * maze.cell, maze.cell, maze.cell);
}

/** The blue apron: the building shell around the plan. */
export function drawApron(
  ctx: CanvasRenderingContext2D,
  fieldW: number,
  top: number,
  height: number,
): void {
  ctx.fillStyle = COLORS.planApron;
  ctx.fillRect(0, top, fieldW, height);
}

export function drawPlan(ctx: CanvasRenderingContext2D): void {
  if (!plan) return;
  ctx.drawImage(plan, originX, originY, planW, planH);
  if (dots) ctx.drawImage(dots, originX, originY, planW, planH);
}

/**
 * The level-cleared beat: the store lights go up.
 *
 * Pac-Man flashes the maze walls; the IKEA reading of that is the overhead
 * lights being switched on at the end of trading, which is a thing that actually
 * happens and which every shopper has been chased out by. One full-plate rect
 * over the already-baked layers — no second bake, no new art.
 */
export function drawLightsUp(
  ctx: CanvasRenderingContext2D,
  alpha: number,
): void {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha) * 0.85;
  ctx.fillStyle = COLORS.surface;
  ctx.fillRect(originX, originY, planW, planH);
  ctx.restore();
}
