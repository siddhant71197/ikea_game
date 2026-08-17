import { PLAYER, pxPerSec } from '../config/tuning';
import { DIR } from '../core/types';
import type { Dir, Mover } from '../core/types';
import { makeMover, resetMover, stepMover } from './mover';
import type { MoveMods } from './mover';
import type { Maze } from './maze';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  PLAYER — and a mouth that stops when the player does.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents (1): the chomp driven by wall time. `phase += dt`
 * is what everybody writes, and it is wrong in the one situation the player
 * stares at longest — pressed into a dead end, or waiting at a wall for a
 * chaser to pass. Pac-Man is motionless and his mouth is still chewing fresh
 * air. So the phase advances with DISTANCE TRAVELLED: stop moving and the
 * mouth stops, at whatever opening it had. Nobody will name it; everybody would
 * feel the other one.
 *
 * The failure this prevents (2): speed assembled at the call site. Base tiles
 * per second and the power-up multiplier must be folded in exactly one place or
 * a temporary effect will one day be applied twice — a player who is briefly
 * faster than the invariant in CHASER.headroom allows. It is composed here,
 * converted to reference units through pxPerSec (never pixels — see the tuning
 * header), and written to `mover.speed`, which stepMover consumes as final.
 *
 * `invuln` is seconds, counted down here and read by collision. It is NOT
 * "lives > 0" or a boolean flag someone has to remember to clear: the respawn
 * grace and the tunnel grace both need a clock, and one clock is one bug.
 */
export class Player {
  readonly mover: Mover;

  lives = PLAYER.lives;
  /** Seconds of contact immunity left. Collision must consult this. */
  invuln = 0;
  /** 0..1, one full open-shut per cycle. Advances with distance, not time. */
  chompPhase = 0;

  constructor(tile: number) {
    this.mover = makeMover(tile, 'player');
  }

  /**
   * Input's only entry point. A HELD direction never expires; a flick is
   * buffered for MOVE.bufferSec and then forgotten. DIR.NONE means "the finger
   * came off": the buffered turn stands, it just starts ageing.
   */
  setIntent(dir: Dir, held: boolean): void {
    const m = this.mover;
    if (dir === DIR.NONE) {
      m.held = false;
      return;
    }
    m.want = dir;
    m.wantAge = 0;
    m.held = held;
  }

  update(maze: Maze, mods: MoveMods, dt: number, onTileEntered?: (tile: number) => void): void {
    const m = this.mover;
    const base = pxPerSec(PLAYER.baseTilesPerSec, maze.cell);
    m.speed = pxPerSec(PLAYER.baseTilesPerSec * mods.speedMult, maze.cell);

    const tile0 = m.tile;
    const ox0 = m.ox;
    const oy0 = m.oy;

    stepMover(m, maze, mods, dt, onTileEntered);

    // Distance actually covered. Within a tile it is the offset delta; across a
    // handover (or a doorway) the offsets are no longer comparable, so fall
    // back to the step the mover was granted — it moved, which is all the mouth
    // needs to know.
    let moved: number;
    if (m.tile === tile0) {
      const dx = m.ox - ox0;
      const dy = m.oy - oy0;
      moved = (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy);
    } else {
      moved = m.speed * dt;
    }

    const cycle = PLAYER.chompSec * base;
    if (cycle > 0 && moved > 0) {
      this.chompPhase += moved / cycle;
      if (this.chompPhase >= 1) this.chompPhase -= Math.floor(this.chompPhase);
    }

    if (this.invuln > 0) {
      this.invuln -= dt;
      if (this.invuln < 0) this.invuln = 0;
    }
  }

  /** Spend a life. Freeze, animation and the respawn timer are the scene's job. */
  die(): void {
    if (this.lives > 0) this.lives--;
    this.invuln = 0;
    this.mover.dir = DIR.NONE;
    this.mover.want = DIR.NONE;
    this.mover.held = false;
  }

  respawn(tile: number): void {
    resetMover(this.mover, tile, DIR.NONE);
    this.invuln = PLAYER.respawnInvulnSec;
    this.chompPhase = 0;
  }
}
