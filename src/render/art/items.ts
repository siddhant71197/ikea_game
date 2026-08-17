/**
 * ══════════════════════════════════════════════════════════════════════════
 *  ITEMS — the two things on the floor worth driving over.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * A classic Pac-Man has exactly two collectibles, and so does this: the dot and
 * the power pellet. Here they are a GLIMMA tealight and an IKEA logo medallion.
 *
 * THE FAILURE THIS FILE IS SHAPED TO PREVENT is drawing either of them as
 * literal miniature objects. Both are eaten at speed, in peripheral vision, at
 * around eleven and twenty-five reference units — which on a 390-wide phone is
 * seven and sixteen CSS pixels. At that size detail is not detail, it is noise,
 * and noise on the floor of a maze costs the player the read they need to plan a
 * corner. So both are built from concentric primitives that degrade to a legible
 * blob: the tealight is a ring with a bright centre, the medallion is a blue
 * disc with a yellow lens.
 *
 * The medallion carries a second constraint the tealight does not. It is the
 * IKEA mark, so it may be simplified but it may not be WRONG — the proportions
 * of the yellow ellipse inside its blue field are the thing people recognise,
 * and they are preserved here even though the wordmark is not drawn.
 */

import { BRAND, COLORS } from '../../config/theme';

const TAU = Math.PI * 2;

// ─── The dot ────────────────────────────────────────────────────────────────

/**
 * A GLIMMA tealight. `r` is the outer radius, about 8 reference units.
 *
 * Every one of these is counted, and the total is printed on the receipt at the
 * end of the run — which is why the dot is a real product and not an abstract
 * pip. There are 96 of them in the maze.
 */
export function drawTealight(ctx: CanvasRenderingContext2D, r: number): void {
  // The aluminium cup, as a ring rather than a disc: the ring is what survives
  // being four pixels across, because a disc would just swallow the wax.
  ctx.strokeStyle = COLORS.pelletCup;
  ctx.lineWidth = r * 0.3;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.85, 0, TAU);
  ctx.stroke();

  ctx.fillStyle = COLORS.pelletWax;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.62, 0, TAU);
  ctx.fill();

  ctx.fillStyle = COLORS.pelletFlame;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.26, 0, TAU);
  ctx.fill();
}

// ─── The power pellet ───────────────────────────────────────────────────────

/**
 * The IKEA logo medallion. `r` is the outer radius, about 13 reference units.
 *
 * This is the game's only power-up and it is the brand mark itself, which makes
 * it the single most-scrutinised piece of art in the build: four of them sit on
 * screen for the whole level, and a player stares at one every time they plan a
 * run at the ghosts.
 *
 * WHY IT IS A DISC AND NOT THE FULL LOGO. `drawIkeaMark` paints the real mark —
 * a blue RECTANGLE with a yellow ellipse inset — at an aspect ratio of 2.459.
 * Dropped into a 40-unit maze cell that gives a lozenge 33 units wide and 13
 * tall, which reads as a lozenge rather than a pellet, sits wrong against a
 * round tealight, and leaves the wordmark at four units high: present, illegible,
 * and therefore worse than absent. So the medallion is the mark's IDEA at pellet
 * scale — the yellow lens in its blue field — rather than a shrunken copy of it.
 *
 * THE PROPORTIONS ARE THE REAL ONES. In the shipped asset the ellipse spans
 * 47.26/49.18 of the half-width and 17.67/20 of the half-height, and the blue
 * margin is ANISOTROPIC: thinner left and right than top and bottom. Both ratios
 * are reproduced below. Drawing a circular yellow blob on a blue disc would be
 * easier and would read, to anyone who knows the mark, as slightly wrong in a
 * way they could not name.
 */
export function drawMedallion(ctx: CanvasRenderingContext2D, r: number): void {
  // The blue plate, as a disc. Round, because it sits in a round hole in the
  // player's attention next to 96 round tealights.
  ctx.fillStyle = BRAND.colors.blue;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  // The yellow lens, at the real asset's ratios: 0.961 of the half-width and
  // 0.884 of the half-height. The 8% difference between them is the whole
  // reason this is an ellipse and not a circle.
  ctx.fillStyle = BRAND.colors.yellow;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.961 * 0.82, r * 0.884 * 0.82, 0, 0, TAU);
  ctx.fill();

  // A hairline of plate blue back across the lens, at the wordmark's own
  // colour. It is not letterforms — nothing legible fits — but it breaks the
  // flat yellow into something that reads as a mark with writing on it rather
  // than a plain counter, which is what the eye is expecting at this size.
  ctx.fillStyle = BRAND.colors.blueWordmark;
  ctx.fillRect(-r * 0.5, -r * 0.1, r, r * 0.2);
}
