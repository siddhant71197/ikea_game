import { DIR_X, DIR_Y } from '../core/types';
import type { Dir } from '../core/types';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  GRID — tile, column/row and pixel, converted in exactly ONE place.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents: the second `row * cols + col`. It is four
 * characters, everybody can write it, and that is the problem — the moment two
 * files own the conversion, one of them is free to disagree about whether the
 * origin is the tile's corner or its centre, or to forget that a tile on the
 * right edge has no right-hand neighbour and wrap onto the next row instead.
 * Neither mistake throws. The symptom is a chaser that walks through a wall
 * once every few floors, at a column nobody can reproduce, because the bug is
 * arithmetic and not logic.
 *
 * So: every index is built here, every neighbour is looked up here (returning
 * -1 off-grid rather than a wrapped index), and every pixel centre is derived
 * here. Nothing in this file allocates, nothing is a method, nothing holds
 * state — `cols`, `cell` and the origins are passed in so a headless harness
 * can ask about a grid it never instantiated.
 *
 * `neighbour` takes `rows` even though the index maths does not need it: the
 * vertical bounds check is the whole reason the function exists, and a
 * signature that lets a caller skip it is a signature that invites the bug.
 */

export function idx(col: number, row: number, cols: number): number {
  return row * cols + col;
}

export function colOf(tile: number, cols: number): number {
  return tile % cols;
}

export function rowOf(tile: number, cols: number): number {
  return (tile / cols) | 0;
}

/** The tile one step in `dir`, or -1 if that step leaves the grid. */
export function neighbour(tile: number, dir: Dir, cols: number, rows: number): number {
  const col = (tile % cols) + (DIR_X[dir] ?? 0);
  const row = ((tile / cols) | 0) + (DIR_Y[dir] ?? 0);
  if (col < 0 || col >= cols || row < 0 || row >= rows) return -1;
  return row * cols + col;
}

/** Centre of the tile in reference units. Movers carry an offset from this. */
export function tileCentreX(tile: number, cols: number, cell: number, originX: number): number {
  return originX + (tile % cols) * cell + cell * 0.5;
}

export function tileCentreY(tile: number, cols: number, cell: number, originY: number): number {
  return originY + ((tile / cols) | 0) * cell + cell * 0.5;
}

/**
 * Squared tile distance. Squared ON PURPOSE: the chaser target rule compares
 * distances and never reports one, so the square root is a per-chaser
 * per-junction cost that buys nothing.
 */
export function tileDistSq(a: number, b: number, cols: number): number {
  const dc = (a % cols) - (b % cols);
  const dr = ((a / cols) | 0) - ((b / cols) | 0);
  return dc * dc + dr * dr;
}
