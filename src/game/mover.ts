import { MOVE } from '../config/tuning';
import { DIR, DIR_X, DIR_Y, OPPOSITE } from '../core/types';
import type { ActorKind, Dir, Mover } from '../core/types';
import { neighbour } from './grid';
import { F } from './maze';
import type { Maze } from './maze';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  MOVER — one grid-locked step, and the neutral that is not zero.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE TRAP THIS FILE EXISTS TO SHOUT ABOUT: `NEUTRAL_MODS.cornerTolFrac` is
 * `MOVE.cornerTolFrac`, NOT 0.
 *
 * Every other field in MoveMods is a MULTIPLIER, where the identity is 1 and
 * the empty value 0 would be caught within a second of play — a speedMult of 0
 * does not move. `cornerTolFrac` is not a multiplier: it is the absolute
 * tolerance band, and modifiers compose with `min()` so that the tightest
 * active effect wins. `min(0, anything)` is 0. A neutral of 0
 * therefore means NO PERPENDICULAR TURN IS EVER LEGAL: the player walks in a
 * straight line until they hit a wall, and NOTHING RAISES AN ERROR ANYWHERE.
 * It reads as unresponsive controls, which is the one bug report you cannot act
 * on. Whoever writes the next MoveMods field: check the identity, not the zero.
 *
 * `turnDipMult`/`turnDipSec` are permanently neutral under classic rules — no
 * effect dips the speed on a turn any more. The struct keeps them, and the
 * warning above keeps applying, because the moment anything composes mods again
 * the identity question is back and it is silent when answered wrong.
 *
 * The failure this prevents (2): the mover that is one pixel off the axis. A
 * turn taken at a tolerance of 13 units leaves 13 units of cross-axis offset,
 * and the mover spends the rest of the corridor a hair off centre — colliding
 * with a chaser it looks clear of, and arriving at the next junction outside
 * the band. So a taken turn SNAPS the cross-axis offset to 0. That one line is
 * the entire cornering feel, and at 60Hz nobody has ever seen it happen.
 *
 * ─── The cornering tradeoff, recorded on purpose ──────────────────────────
 * Real Pac-Man lets you PRE-turn: hold up while running left and you begin
 * moving up before you reach the centre, cutting the corner diagonally. It is
 * better, and it is not what this does. Pre-turning needs a genuine two-axis
 * update — the mover is in two tiles at once, so blocking, tile handover and
 * contact each grow a case, and the tunnel teleport would have to agree about
 * which tile you are "in". The snap buys about 95% of the feel
 * for about 20% of the code, and every line that would change on upgrading is
 * inside stepMover. That is the whole reason the tradeoff is affordable.
 *
 * `speed` on the Mover is already the FINAL reference-units-per-second the
 * caller wants — Player folds in mods.speedMult before stepping. It is not
 * multiplied again here.
 */

export interface MoveMods {
  speedMult: number;
  /** ABSOLUTE band, not a multiplier. Composes with min(). See the header. */
  cornerTolFrac: number;
  /** Permanently neutral under classic rules. Kept: see the header. */
  turnDipMult: number;
  /** Permanently neutral under classic rules. Kept: see the header. */
  turnDipSec: number;
}

export const NEUTRAL_MODS: MoveMods = {
  speedMult: 1,
  cornerTolFrac: MOVE.cornerTolFrac,
  turnDipMult: 1,
  turnDipSec: 0,
};

export function makeMover(tile: number, kind: ActorKind): Mover {
  return {
    tile,
    ox: 0,
    oy: 0,
    px: 0,
    py: 0,
    dir: DIR.NONE,
    want: DIR.NONE,
    wantAge: 0,
    speed: 0,
    turnDip: 0,
    transit: 0,
    held: false,
    kind,
  };
}

/** Put a mover back on a tile, dead centre, with no buffered anything. */
export function resetMover(m: Mover, tile: number, dir: Dir): void {
  m.tile = tile;
  m.ox = 0;
  m.oy = 0;
  m.dir = dir;
  m.want = DIR.NONE;
  m.wantAge = 0;
  m.turnDip = 0;
  m.transit = 0;
  m.held = false;
}

function isVertical(d: Dir): boolean {
  return d === DIR.UP || d === DIR.DOWN;
}

/**
 * One fixed step. Order matters and is the order documented below; in
 * particular the turn is resolved BEFORE the advance, so a turn granted this
 * step moves this step rather than idling one frame at the junction.
 */
export function stepMover(
  m: Mover,
  maze: Maze,
  mods: MoveMods,
  dt: number,
  onTileEntered?: (tile: number) => void,
): void {
  // 1. Mid-tunnel-teleport: nothing else applies, not even input.
  if (m.transit > 0) {
    m.transit -= dt;
    if (m.transit < 0) m.transit = 0;
    return;
  }

  const cell = maze.cell;
  const tol = mods.cornerTolFrac * cell;

  // 2. A flicked turn decays; a HELD one never does.
  if (m.want !== DIR.NONE && !m.held) {
    m.wantAge += dt;
    if (m.wantAge > MOVE.bufferSec) {
      m.want = DIR.NONE;
      m.wantAge = 0;
    }
  }

  if (m.want !== DIR.NONE && m.want === m.dir) {
    m.want = DIR.NONE;
    m.wantAge = 0;
  }

  if (m.want !== DIR.NONE) {
    if (m.dir !== DIR.NONE && m.want === OPPOSITE[m.dir]) {
      // 3. Reversal is free and instant — no tolerance, because you are already
      //    on the axis you are reversing along. The only gate is a tightened
      //    tolerance, which asks to be near enough to the centre to swing round.
      const along = isVertical(m.dir) ? m.oy : m.ox;
      const tight = mods.cornerTolFrac < MOVE.cornerTolFrac;
      if (!tight || (along < 0 ? -along : along) <= tol) {
        m.dir = m.want;
        m.want = DIR.NONE;
        m.wantAge = 0;
      }
    } else {
      // 4. Perpendicular turn: inside the band, and there is floor that way.
      const cross = isVertical(m.want) ? m.ox : m.oy;
      const mag = cross < 0 ? -cross : cross;
      if (mag <= tol && maze.isOpen(m.tile, m.want)) {
        const ahead = neighbour(m.tile, m.want, maze.cols, maze.rows);
        if (maze.canEnter(ahead, m.kind)) {
          // THE SNAP. See the header — this line is the cornering feel.
          if (isVertical(m.want)) m.ox = 0;
          else m.oy = 0;
          m.dir = m.want;
          m.want = DIR.NONE;
          m.wantAge = 0;
          m.turnDip = mods.turnDipSec;
        }
      }
    }
  }

  // 5. Advance.
  if (m.dir !== DIR.NONE) {
    const step = (m.turnDip > 0 ? m.speed * mods.turnDipMult : m.speed) * dt;
    const ahead = neighbour(m.tile, m.dir, maze.cols, maze.rows);
    const blocked = !maze.isOpen(m.tile, m.dir) || !maze.canEnter(ahead, m.kind);

    if (isVertical(m.dir)) {
      const sy = DIR_Y[m.dir] ?? 0;
      m.oy += sy * step;
      // Blocked: clamp to the tile CENTRE, never the wall face. A non-integer
      // resting offset would make turning out of a dead end feel measurably
      // different from turning at a junction, for no reason the player can see.
      if (blocked && m.oy * sy > 0) m.oy = 0;
    } else {
      const sx = DIR_X[m.dir] ?? 0;
      m.ox += sx * step;
      if (blocked && m.ox * sx > 0) m.ox = 0;
    }

    // 6. Hand over to the next tile once past the halfway line.
    const half = cell * 0.5;
    let guard = 4;
    while (guard-- > 0) {
      const along = isVertical(m.dir) ? m.oy : m.ox;
      const mag = along < 0 ? -along : along;
      if (mag <= half) break;
      const next = neighbour(m.tile, m.dir, maze.cols, maze.rows);
      if (next < 0) {
        if (isVertical(m.dir)) m.oy = 0;
        else m.ox = 0;
        break;
      }
      m.tile = next;
      if (isVertical(m.dir)) m.oy -= (DIR_Y[m.dir] ?? 0) * cell;
      else m.ox -= (DIR_X[m.dir] ?? 0) * cell;
      onTileEntered?.(next);

      // 7. The Pac-Man side tunnel: walk off one edge, appear at the other,
      //    same direction and same offset.
      const link = maze.doorTo[next] ?? -1;
      if (((maze.tile[next] ?? 0) & F.DOORWAY) !== 0 && link >= 0) {
        m.tile = link;
        m.transit = MOVE.doorwayTransitSec;
        break;
      }
    }
  }

  if (m.turnDip > 0) {
    m.turnDip -= dt;
    if (m.turnDip < 0) m.turnDip = 0;
  }
}
