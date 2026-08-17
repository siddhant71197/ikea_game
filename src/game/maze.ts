import { DIR, DIR_BIT } from '../core/types';
import type { ActorKind, Dir } from '../core/types';
import type { MazeSource } from '../config/floors';
import { neighbour } from './grid';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  MAZE — the floor as flat arrays, compiled once and never reshaped.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents (1): the walkability check that grew a special
 * case. Movement asks "can I go that way", chaser pathing asks the same
 * question at every junction, and the renderer asks a third version of it. If
 * each computes walkability from the tile flags then the three answers are free
 * to drift, and the symptom is a chaser pathing through something the player
 * cannot cross. So walkability is PRECOMPUTED once into `open[]`, one packed
 * 4-bit mask per tile, and every site reads that one array.
 *
 * Precomputing is also just cheaper: `isOpen` is a bounds check and a bit-and,
 * called several times per mover per step, instead of four neighbour lookups.
 *
 * The failure this prevents (2): the array that changes at two different rates.
 * `tile` (walls, the den, the tunnel) changes about once a MAZE; `content` (the
 * dots and the four medallions) changes about 240 times a level as the player
 * eats it. Fusing them into one array would mean every dot pickup dirties the
 * structure the wall renderer caches off, so either the renderer re-bakes the
 * whole plan 240 times a round or it stops caching. Two arrays: the renderer
 * bakes walls off `tile` once and re-walks only `content`.
 *
 * WHERE THE PATCHING WENT. This file used to keep `open[]` patchable per tile,
 * because openable bridges could turn a wall into floor mid-level. Classic
 * Pac-Man has no such thing: NOTHING MUTATES WALKABILITY AFTER COMPILE. So
 * `open[]` is built exactly once by `buildOpen()` and is thereafter read-only,
 * and the incremental patch path is gone rather than kept "just in case" — a
 * mutation path with no caller is a mutation path nobody maintains.
 */

// ─── Tile flags (one bit each; `tile` is a Uint8Array, so eight is the lot) ──

export const F = {
  /** Floor. Everything else is a modifier on top of this. */
  WALK: 1,
  /** Tunnel mouth: entering teleports to `doorTo`. */
  DOORWAY: 2,
  /** Inside the side tunnel. Chasers are slowed here; see the chaser rules. */
  TUNNEL: 4,
  /** Inside the den. */
  DEN: 8,
  /** The den door. Chasers and eyes pass; the player does not. */
  GATE: 16,
} as const;

// ─── Content codes (one per tile; zero means nothing left to collect) ───────

export const C = {
  EMPTY: 0,
  DOT: 1,
  MEDALLION: 2,
} as const;

const DIRS: readonly Dir[] = [DIR.UP, DIR.LEFT, DIR.DOWN, DIR.RIGHT];

export class Maze {
  readonly tile: Uint8Array;
  /** Packed DIR_BIT mask of legal steps OUT of each tile, walls only. */
  readonly open: Uint8Array;
  readonly content: Uint8Array;
  /** Tunnel destination per tile, or -1. */
  readonly doorTo: Int32Array;

  spawnTile = -1;
  denTiles: Int32Array = new Int32Array(0);
  gateTile = -1;
  /** Dots present at compile time. The level-clear test counts down to this. */
  dotTotal = 0;

  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  readonly originX: number;
  readonly originY: number;

  /**
   * Fields are declared and assigned explicitly rather than using TypeScript's
   * `constructor(readonly cols: number)` parameter-property shorthand.
   *
   * The shorthand is nicer to read and it does not survive Node's strip-only
   * type stripping — it is the one piece of TS syntax that has to EMIT code
   * rather than just delete annotations, so `node tools/simulate.ts` dies with
   * ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX the moment a harness imports this file.
   * Since the whole point of keeping game/ free of `document` is that the real
   * engine can run headless, the shorthand costs us exactly the thing the
   * layering rule is protecting. So: longhand, deliberately.
   */
  constructor(cols: number, rows: number, cell: number, originX: number, originY: number) {
    this.cols = cols;
    this.rows = rows;
    this.cell = cell;
    this.originX = originX;
    this.originY = originY;
    const n = cols * rows;
    this.tile = new Uint8Array(n);
    this.open = new Uint8Array(n);
    this.content = new Uint8Array(n);
    this.doorTo = new Int32Array(n).fill(-1);
  }

  static compile(def: MazeSource, cell: number, originX: number, originY: number): Maze {
    const m = new Maze(def.cols, def.rows, cell, originX, originY);
    const den: number[] = [];

    for (let r = 0; r < def.rows; r++) {
      const tRow = def.tiles[r] ?? '';
      for (let c = 0; c < def.cols; c++) {
        const t = r * def.cols + c;
        const ch = tRow[c] ?? '#';
        let flags: number = F.WALK;
        let content: number = C.EMPTY;

        switch (ch) {
          case '#':
            flags = 0;
            break;
          case '.':
            content = C.DOT;
            break;
          case 'o':
            content = C.MEDALLION;
            break;
          case 'T':
            // Tunnel interior: walkable, and deliberately never seeded with a
            // dot — a dot out there would make the tunnel a place to farm.
            flags |= F.TUNNEL;
            break;
          case 'S':
            flags |= F.TUNNEL | F.DOORWAY;
            break;
          case 'P':
            m.spawnTile = t;
            break;
          case 'G':
            flags |= F.DEN;
            den.push(t);
            break;
          case '=':
            flags |= F.GATE;
            if (m.gateTile < 0) m.gateTile = t;
            break;
          default:
            // An unknown glyph is a typo in a hand-authored plan. Treat it as
            // plain floor: a wall would silently strand a region, and stranding
            // is far harder to spot than a missing dot.
            break;
        }

        m.tile[t] = flags;
        m.content[t] = content;
        if (content === C.DOT) m.dotTotal++;
      }
    }

    m.denTiles = Int32Array.from(den);

    const a = def.tunnel[0] ?? -1;
    const b = def.tunnel[1] ?? -1;
    if (a >= 0 && b >= 0 && a < m.doorTo.length && b < m.doorTo.length) {
      m.doorTo[a] = b;
      m.doorTo[b] = a;
    }

    m.buildOpen();
    return m;
  }

  // ─── Queries ──────────────────────────────────────────────────────────────

  /** Off-grid is false; the gate is a filter — chasers and eyes pass, not you. */
  canEnter(tile: number, kind: ActorKind): boolean {
    if (tile < 0 || tile >= this.tile.length) return false;
    const f = this.tile[tile] ?? 0;
    if ((f & F.WALK) === 0) return false;
    if ((f & F.GATE) !== 0) return kind !== 'player';
    return true;
  }

  /** The single bit-and movement runs on. Walls only — see canEnter for kinds. */
  isOpen(tile: number, dir: Dir): boolean {
    if (tile < 0 || tile >= this.open.length) return false;
    return ((this.open[tile] ?? 0) & (DIR_BIT[dir] ?? 0)) !== 0;
  }

  contentAt(tile: number): number {
    if (tile < 0 || tile >= this.content.length) return C.EMPTY;
    return this.content[tile] ?? C.EMPTY;
  }

  /** Reads and clears in one call, so no site can eat a dot twice. */
  takeContent(tile: number): number {
    if (tile < 0 || tile >= this.content.length) return C.EMPTY;
    const v = this.content[tile] ?? C.EMPTY;
    if (v !== C.EMPTY) this.content[tile] = C.EMPTY;
    return v;
  }

  /** Whole-array scan. Called on pickup and at level start, never per frame. */
  countContent(code: number): number {
    let n = 0;
    for (let t = 0; t < this.content.length; t++) if (this.content[t] === code) n++;
    return n;
  }

  // ─── Build ────────────────────────────────────────────────────────────────

  /** Walkable for MOVEMENT AND PATHING alike. See header (1). */
  private walkable(tile: number): boolean {
    return ((this.tile[tile] ?? 0) & F.WALK) !== 0;
  }

  /** Called once, from compile. Nothing after it may change `tile` or `open`. */
  private buildOpen(): void {
    for (let t = 0; t < this.open.length; t++) {
      let mask = 0;
      if (this.walkable(t)) {
        for (let d = 0; d < DIRS.length; d++) {
          const dir = DIRS[d] ?? DIR.NONE;
          const n = neighbour(t, dir, this.cols, this.rows);
          if (n >= 0 && this.walkable(n)) mask |= DIR_BIT[dir] ?? 0;
        }
      }
      this.open[t] = mask;
    }
  }
}
