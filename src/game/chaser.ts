import { MAZE_DEF } from '../config/floors';
import { CHASER, pxPerSec } from '../config/tuning';
import { DIR, DIR_X, DIR_Y, OPPOSITE } from '../core/types';
import type { Dir, Mover } from '../core/types';
import { colOf, idx, neighbour, rowOf, tileDistSq } from './grid';
import { levelParams } from './level';
import type { LevelParams } from './level';
import { F } from './maze';
import type { Maze } from './maze';
import { makeMover, resetMover, stepMover, NEUTRAL_MODS } from './mover';
import type { Mode } from './waves';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  CHASER — four personalities, one decision, taken once per tile.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents (1): PATHING PER FRAME. Ask "which way is closest
 * to the target" every frame and a chaser standing at a junction re-answers it
 * sixty times a second — with a target that moves, so the answer flips, and the
 * chaser shivers in place or oscillates between two corridors. It also stops
 * being predictable, and a Pac-Man chaser MUST be predictable: the entire skill
 * of the game is reading where they will turn and getting there first. So the
 * choice is made exactly ONCE, on entering a tile, and then it is honoured all
 * the way across that tile even if the player doubles back mid-corridor.
 *
 * The failure this prevents (2): the second mover. It is very tempting to
 * advance a chaser with its own two lines of `tile += dir` rather than route it
 * through stepMover — chasers do not corner-buffer, do not need the tolerance
 * band, and it looks like less code. The moment that exists, the chaser and the
 * player disagree about what a wall is: the mover's blocked-clamp, the tunnel
 * handover and the doorway teleport all live in stepMover, and a chaser that
 * reimplements two of the three walks into the tunnel and never comes out. A
 * chaser therefore only ever sets `mover.want` at a tile centre and lets the
 * shared code do the rest, with NEUTRAL_MODS — no chaser is ever modded.
 *
 * The failure this prevents (3): the reverse that is never allowed. The rule is
 * "no U-turns", and if it is absolute then a force-reverse into a dead-end stub
 * (or a fright reversal on the tunnel mouth) leaves a chaser with an empty legal
 * set, and it sits there for the rest of the level. Every rejection path below
 * ends with "if nothing is legal, take the reverse". A chaser must never wedge.
 *
 * ─── The four personalities ────────────────────────────────────────────────
 * Index order matches CHASERS in theme.ts, and each is one of the arcade four:
 *
 *   0 runaway = Blinky   your tile. Plus the Elroy gear change, which is the
 *                        only difficulty that comes from PROGRESS through a
 *                        level rather than from the level number.
 *   1 restock = Pinky    four tiles ahead of your nose. Deliberately WITHOUT
 *                        the arcade's up-facing overflow bug (facing up also
 *                        shifted the target four tiles LEFT, because the 6502
 *                        added the row and column offsets in one place). It is
 *                        a famous bug, it is still a bug, and a player who has
 *                        learned to trust "he cuts me off ahead" is not helped
 *                        by it silently aiming somewhere else on one axis.
 *   2 queue   = Inky     the vector from the runaway through the tile two ahead
 *                        of you, doubled. The one chaser whose target you
 *                        cannot read without looking at ANOTHER chaser, which
 *                        is exactly why the pack feels coordinated.
 *   3 sign    = Clyde    you, until it gets within eight tiles, then its own
 *                        corner. It is the one that lets you breathe, and the
 *                        shy radius is why a corner is ever safe.
 *
 * Scatter targets are corners OUTSIDE the walkable plan. They are never
 * reached, and that is the mechanism: an unreachable target makes a chaser
 * orbit the corner block forever, which is the "leave the player alone" phase
 * expressed entirely in the same one pathing rule.
 */

export type ChaserState = 'house' | 'leaving' | 'scatter' | 'chase' | 'frightened' | 'eaten';

/**
 * Everything the pathing needs from the rest of the world, passed in rather
 * than reached for. It is what lets a headless harness drive a chaser with no
 * player, no scene and no clock.
 *
 * `frightRng` MUST be the simulation's stream, never a cosmetic one. Frightened
 * turns change where a chaser IS, so a replay that draws them from a different
 * stream diverges within a second and the recording is worthless.
 */
export interface ChaseContext {
  playerTile: number;
  playerDir: Dir;
  blinkyTile: number;
  mode: Mode;
  level: number;
  dotsRemaining: number;
  dotTotal: number;
  frightRng: () => number;
}

/**
 * Which house seat each index waits on, as a slot into MAZE_DEF.houseSeats
 * (left, centre, right). The runaway starts outside and only ever uses this
 * after being eaten, so it takes the centre.
 */
const SEAT_SLOT: readonly number[] = [1, 1, 0, 2];

/** The compiled maze is the authority; the source is the fallback. */
function gateOf(maze: Maze): number {
  return maze.gateTile >= 0 ? maze.gateTile : MAZE_DEF.gateTile;
}

/** The tile directly above the gate: where a chaser leaves to, and re-enters from. */
function gateExitOf(maze: Maze): number {
  return gateOf(maze) - maze.cols;
}

function seatTile(index: number, maze: Maze): number {
  const slot = SEAT_SLOT[index] ?? 1;
  const seat = MAZE_DEF.houseSeats[slot] ?? -1;
  if (seat >= 0 && seat < maze.tile.length) return seat;
  const den = maze.denTiles[slot] ?? -1;
  return den >= 0 ? den : maze.spawnTile;
}

function startTile(index: number, maze: Maze): number {
  if (index <= 0) {
    const t = MAZE_DEF.blinkyStart;
    return t >= 0 && t < maze.tile.length ? t : maze.spawnTile;
  }
  return seatTile(index, maze);
}

/** Column/row to a tile, clamped onto the grid. Off-grid targets are legal as
 *  DIRECTIONS but must never be handed to `idx` unclamped — the wrap it would
 *  produce is a target on the far side of the board. */
function packClamped(col: number, row: number, maze: Maze): number {
  const c = col < 0 ? 0 : col > maze.cols - 1 ? maze.cols - 1 : col;
  const r = row < 0 ? 0 : row > maze.rows - 1 ? maze.rows - 1 : row;
  return idx(c | 0, r | 0, maze.cols);
}

function cornerTile(index: number, maze: Maze): number {
  const pair = CHASER.scatterCorner[index] ?? CHASER.scatterCorner[0];
  return packClamped(pair[0], pair[1], maze);
}

/**
 * The target a chaser is steering at THIS instant. Pure, exported, and testable
 * on its own — the four personalities are the part of this file most likely to
 * be argued about, so they are readable without instantiating anything.
 *
 * `selfTile` is only consulted by index 3, whose rule is a distance from its
 * own position; -1 (the default) means "assume far", i.e. chase the player.
 */
export function targetTile(
  index: number,
  ctx: ChaseContext,
  maze: Maze,
  selfTile = -1,
): number {
  if (ctx.mode === 'scatter') return cornerTile(index, maze);

  const cols = maze.cols;
  const pc = colOf(ctx.playerTile, cols);
  const pr = rowOf(ctx.playerTile, cols);
  const dx = DIR_X[ctx.playerDir] ?? 0;
  const dy = DIR_Y[ctx.playerDir] ?? 0;

  switch (index) {
    case 0:
      // runaway: straight at you.
      return packClamped(pc, pr, maze);

    case 1:
      // restock: ahead of your nose, on BOTH axes and only the ones you face.
      return packClamped(
        pc + dx * CHASER.restockLeadTiles,
        pr + dy * CHASER.restockLeadTiles,
        maze,
      );

    case 2: {
      // queue: reflect the runaway through the tile two ahead of you.
      const ac = pc + dx * 2;
      const ar = pr + dy * 2;
      const bc = colOf(ctx.blinkyTile, cols);
      const br = rowOf(ctx.blinkyTile, cols);
      return packClamped(ac * 2 - bc, ar * 2 - br, maze);
    }

    default: {
      // sign: bold at range, shy up close.
      const shy = CHASER.signShyTiles * CHASER.signShyTiles;
      if (selfTile >= 0 && tileDistSq(selfTile, ctx.playerTile, cols) <= shy) {
        return cornerTile(index, maze);
      }
      return packClamped(pc, pr, maze);
    }
  }
}

export class Chaser {
  readonly mover: Mover;
  index: number;
  state: ChaserState;
  /** The house release counter. The SCENE increments it; the chaser only holds it. */
  dotCounter = 0;
  /** Index 0 only. Recomputed every update from the dots left on the board. */
  elroy: 0 | 1 | 2 = 0;

  /** Direction of the house bob, ±1. */
  private bobDir = 1;
  /** Scratch for the legal-direction set. Preallocated: this runs per tile entry. */
  private readonly legal: Dir[] = [DIR.NONE, DIR.NONE, DIR.NONE, DIR.NONE];

  constructor(index: number, tile: number) {
    this.index = index;
    this.state = index === 0 ? 'scatter' : 'house';
    this.mover = makeMover(tile, 'chaser');
    this.mover.dir = index === 0 ? DIR.LEFT : DIR.UP;
  }

  /** Level start and post-death. Puts the pack back exactly where it began. */
  reset(maze: Maze, index: number): void {
    this.index = index;
    const m = this.mover;
    resetMover(m, startTile(index, maze), index === 0 ? DIR.LEFT : DIR.UP);
    m.kind = 'chaser';
    m.speed = 0;
    this.state = index === 0 ? 'scatter' : 'house';
    this.dotCounter = 0;
    this.elroy = 0;
    this.bobDir = 1;
  }

  /**
   * A medallion. Penned and eaten chasers are untouched — the arcade does not
   * hand you a chaser that is already on its way home, and a chaser still in the
   * house has no direction to reverse.
   */
  setFrightened(maze: Maze): void {
    // 'leaving' is included, and the arcade does not include it.
    //
    // A chaser halfway out of the pen is fully visible in the corridor, so to a
    // player it is simply OUT. Leaving it lethal during a medallion means the
    // one chaser that looks identical to the others kills you mid-power-up, and
    // the lesson a player draws is "the medallion is unreliable" rather than
    // "that one had not left yet". Forgiving beats faithful here.
    if (
      this.state !== 'scatter' &&
      this.state !== 'chase' &&
      this.state !== 'frightened' &&
      this.state !== 'leaving'
    ) {
      return;
    }
    this.state = 'frightened';
    const m = this.mover;
    const back = OPPOSITE[m.dir] ?? DIR.NONE;
    // The reverse is into the tile it just came from, so it is walkable by
    // construction — the check only catches a chaser that was reversed twice
    // inside one step, which would leave it facing a wall.
    if (back !== DIR.NONE && maze.isOpen(m.tile, back)) this.aim(back);
  }

  /** The medallion wore off. `mode` is the wave runner's current mode. */
  endFright(mode: Mode): void {
    if (this.state === 'frightened') this.state = mode;
  }

    /**
   * The force-reverse: the tell that makes a wave change legible without a HUD
   * element. Called on every wave flip and by setFrightened.
   *
   * Checked against the maze rather than aimed blind. A reverse is normally
   * always legal — you just came from there — but a chaser flipped on the frame
   * it exits a tunnel has a direction that no longer matches the corridor it is
   * standing in, and aiming into the wall there costs it a whole junction.
   */
  reverse(maze: Maze): void {
    if (this.state !== 'scatter' && this.state !== 'chase' && this.state !== 'frightened') return;
    const m = this.mover;
    const back = OPPOSITE[m.dir] ?? DIR.NONE;
    if (back !== DIR.NONE && maze.isOpen(m.tile, back)) this.aim(back);
  }

  /**
   * Released from the pen. The bob offset is dropped on the way out: leaving is
   * the one walk that starts mid-tile, and half a cell of stale vertical offset
   * is enough to miss the turn onto the gate column.
   */
  leaveHouse(maze: Maze): void {
    if (this.state !== 'house') return;
    this.state = 'leaving';
    const m = this.mover;
    m.oy = 0;
    m.want = DIR.NONE;
    m.wantAge = 0;
    m.held = false;
    if (this.canGo(maze, m.tile, DIR.UP)) m.dir = DIR.UP;
  }

  /** Caught during a fright. Becomes a pair of eyes, and eyes go home. */
  eat(): void {
    this.state = 'eaten';
    this.mover.kind = 'eyes';
  }

  update(maze: Maze, ctx: ChaseContext, dt: number): void {
    const m = this.mover;
    const p = levelParams(ctx.level);

    // Cruise Elroy. Index 0 only, and recomputed rather than latched: a level
    // restart puts the dots back, and a latched gear would survive it.
    this.elroy =
      this.index === 0
        ? ctx.dotsRemaining <= p.elroy2
          ? 2
          : ctx.dotsRemaining <= p.elroy1
            ? 1
            : 0
        : 0;

    // Penned: bob, and nothing else. No pathing, no speed, no tile changes.
    if (this.state === 'house') {
      this.bob(maze, dt);
      return;
    }

    // The wave runner owns scatter/chase; the chaser only follows it. The
    // reversal on the flip is the CALLER's, via reverse() — see WaveRunner.
    if (this.state === 'scatter' || this.state === 'chase') this.state = ctx.mode;

    m.kind = this.state === 'eaten' ? 'eyes' : 'chaser';
    const inTunnel = ((maze.tile[m.tile] ?? 0) & F.TUNNEL) !== 0;
    m.speed = pxPerSec(this.tilesPerSec(p, inTunnel), maze.cell);

    // A chaser with no direction has never decided anything. Everything else
    // decides on ENTERING a tile, below.
    if (m.dir === DIR.NONE) this.choose(maze, ctx);

    const from = m.tile;
    stepMover(m, maze, NEUTRAL_MODS, dt);
    if (m.tile !== from) this.choose(maze, ctx);

    if (this.state === 'leaving') {
      // Out. Hand over to the current wave and pick a direction immediately, so
      // it does not spend a tile walking north out of habit.
      if (m.tile === gateExitOf(maze)) {
        this.state = ctx.mode;
        this.choose(maze, ctx);
      }
    } else if (this.state === 'eaten' && ((maze.tile[m.tile] ?? 0) & F.DEN) !== 0) {
      // Home. Back into the pen and back into the release cycle, exactly as if
      // it had never left — dot counter included.
      resetMover(m, seatTile(this.index, maze), DIR.UP);
      m.kind = 'chaser';
      m.speed = 0;
      this.state = 'house';
      this.dotCounter = 0;
      this.bobDir = 1;
    }
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  /**
   * Every speed in the game goes through pxPerSec; every chaser speed goes
   * through here first. The tunnel is a FLAT override rather than a multiplier
   * because the tuning invariant (`tunnel < ghost * 0.6`, the tunnel is always
   * a refuge) is stated on the row, and multiplying it would quietly break it.
   */
  private tilesPerSec(p: LevelParams, inTunnel: boolean): number {
    if (this.state === 'eaten') return CHASER.eatenTilesPerSec;
    if (inTunnel) return p.tunnel;
    const offset = CHASER.speedOffset[this.index] ?? 1;
    if (this.state === 'frightened') return p.fright;
    if (this.state === 'leaving') return p.ghost * offset;
    const elroy = this.index === 0 ? (CHASER.elroyMult[this.elroy] ?? 1) : 1;
    return p.ghost * offset * elroy;
  }

  private bob(maze: Maze, dt: number): void {
    const m = this.mover;
    m.speed = 0;
    const amp = maze.cell * 0.25;
    m.oy += this.bobDir * CHASER.houseBobUnitsPerSec * dt;
    if (m.oy > amp) {
      m.oy = amp;
      this.bobDir = -1;
    } else if (m.oy < -amp) {
      m.oy = -amp;
      this.bobDir = 1;
    }
  }

  /** Buffer a turn. `held` so it cannot decay: a decision stands until taken. */
  private aim(dir: Dir): void {
    const m = this.mover;
    m.want = dir;
    m.wantAge = 0;
    m.held = true;
  }

  /**
   * Walls, kinds, and the gate.
   *
   * `canEnter` lets ANY chaser through the gate, because eyes have to get home
   * and the penned have to get out. It cannot distinguish the third case, which
   * is the common one: a chaser that is already out and has a target below the
   * house would path straight back into the pen. So the gate is filtered here,
   * by state, and that is the only place the asymmetry lives.
   */
  private canGo(maze: Maze, tile: number, dir: Dir): boolean {
    if (!maze.isOpen(tile, dir)) return false;
    const n = neighbour(tile, dir, maze.cols, maze.rows);
    if (!maze.canEnter(n, this.mover.kind)) return false;
    if (((maze.tile[n] ?? 0) & F.GATE) !== 0) {
      return this.state === 'eaten' || this.state === 'leaving';
    }
    return true;
  }

  /**
   * THE decision. Called on entering a tile and nowhere else.
   *
   * Greedy on straight-line distance to the target — no search, no queue, no
   * path. That is not a shortcut: it IS the arcade rule, and it is why chasers
   * can be baited into a corner they can see out of. A pathfinder would be
   * strictly better at catching the player and strictly worse as a game.
   */
  private choose(maze: Maze, ctx: ChaseContext): void {
    const m = this.mover;

    // Inside the tunnel a chaser does not choose. The arcade does the same, and
    // it is what makes the tunnel readable: whatever went in comes out the other
    // side still going the same way, so it is a place you can plan around.
    const inTunnel = ((maze.tile[m.tile] ?? 0) & F.TUNNEL) !== 0;
    if (inTunnel && m.dir !== DIR.NONE && this.canGo(maze, m.tile, m.dir)) return;

    const back = OPPOSITE[m.dir] ?? DIR.NONE;

    // Ascending DIR order IS up, left, down, right — the arcade tie-break, as a
    // plain loop. See core/types.ts, where the ordering is chosen for this.
    let n = 0;
    for (let d = DIR.UP; d <= DIR.RIGHT; d++) {
      const dir = d as Dir;
      if (dir === back) continue;
      if (!this.canGo(maze, m.tile, dir)) continue;
      this.legal[n++] = dir;
    }

    if (n === 0) {
      // Nothing forward. Take the reverse rather than stall — see header (3).
      if (back !== DIR.NONE && this.canGo(maze, m.tile, back)) this.aim(back);
      return;
    }

    if (this.state === 'frightened') {
      // Pseudo-random from the SIM stream. Never a cosmetic rng.
      const r = ctx.frightRng();
      let k = Math.floor(r * n);
      if (!(k >= 0)) k = 0;
      if (k >= n) k = n - 1;
      this.aim(this.legal[k] ?? DIR.UP);
      return;
    }

    const target =
      this.state === 'eaten'
        ? this.homeTarget(maze)
        : this.state === 'leaving'
          ? gateExitOf(maze)
          : targetTile(this.index, ctx, maze, m.tile);

    let best: Dir = DIR.NONE;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const dir = this.legal[i] ?? DIR.NONE;
      const next = neighbour(m.tile, dir, maze.cols, maze.rows);
      if (next < 0) continue;
      const d2 = tileDistSq(next, target, maze.cols);
      // STRICT less-than, so the first direction in DIR order keeps a tie.
      if (d2 < bestDist) {
        bestDist = d2;
        best = dir;
      }
    }
    if (best !== DIR.NONE) this.aim(best);
  }

  /** Eyes steer for the gate, then for the tile below it, then they are home. */
  private homeTarget(maze: Maze): number {
    const gate = gateOf(maze);
    if (((maze.tile[this.mover.tile] ?? 0) & F.GATE) !== 0) return gate + maze.cols;
    return gate;
  }
}
