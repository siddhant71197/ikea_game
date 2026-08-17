/**
 * ══════════════════════════════════════════════════════════════════════════
 *  TYPES — every struct the simulation reshapes, declared once.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents: hidden-class churn. A Mover that gains a field
 * halfway through a round is a Mover the JIT has to deoptimise, and the symptom
 * is not a crash — it is a frame budget that quietly stops being met on the
 * exact devices we care about. So every struct here is FLAT and MONOMORPHIC:
 * declared with all its fields, allocated once, mutated in place, never spread,
 * never reshaped, never given an optional property that is sometimes absent.
 *
 * This file imports NOTHING. It is the bottom of the dependency graph, which is
 * what lets config/ and game/ both depend on it without either depending on the
 * other.
 */

// ─── Direction ──────────────────────────────────────────────────────────────

/**
 * Pac-Man's canonical order: none, up, left, down, right.
 *
 * Not arbitrary. The chaser tie-break at a junction is "prefer up, then left,
 * then down, then right", and with this ordering that is a plain ascending loop
 * rather than a lookup table with a comment apologising for it.
 */
export const DIR = {
  NONE: 0,
  UP: 1,
  LEFT: 2,
  DOWN: 3,
  RIGHT: 4,
} as const;

export type Dir = (typeof DIR)[keyof typeof DIR];

/** Column delta per direction, indexed by Dir. */
export const DIR_X: readonly number[] = [0, 0, -1, 0, 1];
/** Row delta per direction, indexed by Dir. */
export const DIR_Y: readonly number[] = [0, -1, 0, 1, 0];
/** The reverse of each direction, indexed by Dir. */
export const OPPOSITE: readonly Dir[] = [DIR.NONE, DIR.DOWN, DIR.RIGHT, DIR.UP, DIR.LEFT];
/** One bit per direction, for the packed walkability mask in Maze.open. */
export const DIR_BIT: readonly number[] = [0, 1, 2, 4, 8];

// ─── Movement ───────────────────────────────────────────────────────────────

/** What kind of actor is asking to enter a tile. Gates den doors and bridges. */
export type ActorKind = 'player' | 'chaser' | 'eyes';

/**
 * A grid-locked mover. The player and all four chasers are this exact shape.
 *
 * `ox`/`oy` are the offset from the tile CENTRE in reference units, and are
 * always within half a cell — crossing that boundary is what hands the mover to
 * the next tile. `px`/`py` are last step's world position, kept only so the
 * renderer can interpolate; the simulation never reads them.
 */
export interface Mover {
  tile: number;
  ox: number;
  oy: number;
  px: number;
  py: number;
  dir: Dir;
  /** The buffered turn. Consumed the moment it becomes legal. */
  want: Dir;
  wantAge: number;
  /** Reference units per second. Recomputed every step from tiles/sec. */
  speed: number;
  /** Seconds of castor-judder left after a turn. Trolley power-up only. */
  turnDip: number;
  /** Seconds left inside a Shortcut doorway. Invulnerable while non-zero. */
  transit: number;
  /** True when `want` came from a HELD input, which never decays. */
  held: boolean;
  kind: ActorKind;
}

// ─── Input ──────────────────────────────────────────────────────────────────

/** What the input layer produces. The simulation knows nothing about pointers. */
export interface Intent {
  dir: Dir;
  /** Held inputs re-arm every step; flicks decay after MOVE.bufferSec. */
  held: boolean;
}

export type PointerKind = 'down' | 'move' | 'up' | 'cancel';

// ─── Art descriptors (shape only; values live in config/theme.ts) ───────────

export type DeptGlyph =
  | 'sofa'
  | 'shelf'
  | 'desk'
  | 'counter'
  | 'table'
  | 'bed'
  | 'cot'
  | 'plate'
  | 'pan'
  | 'fabric'
  | 'duvet'
  | 'rug'
  | 'basin'
  | 'box'
  | 'lamp'
  | 'frame';

export interface Department {
  id: string;
  /** The real IKEA sub-department name. */
  name: string;
  /** Tracked caps for the wall label. */
  short: string;
  floor: number;
  tint: string;
  glyph: DeptGlyph;
}

export type ChaserGlyph = 'basket' | 'crate' | 'queue' | 'arrow';

export interface ChaserArt {
  id: string;
  name: string;
  blurb: string;
  body: string;
  trim: string;
  glyph: ChaserGlyph;
}

export interface PowerUpArt {
  id: string;
  name: string;
  label: string;
  blurb: string;
}

// ─── Save ───────────────────────────────────────────────────────────────────

export interface SavePrefs {
  haptics: boolean;
  reducedMotion: boolean;
  /** Which side of the screen the D-pad sits on. */
  dpadRight: boolean;
}

/**
 * What one visit to the store amounted to.
 *
 * Accumulated as FLAT COUNTERS on the session rather than as a list of events:
 * the receipt needs totals, and an array of line objects would allocate on every
 * dot eaten — a hundred allocations a level for data nobody reads until the run
 * is over.
 */
export interface RunSummary {
  score: number;
  /** The level the run ended on, 1..15. */
  level: number;
  levelsCleared: number;
  dotsEaten: number;
  medallions: number;
  ghostsEaten: number;
  /** The biggest single cascade — 4 means all four in one medallion. */
  bestCascade: number;
  deaths: number;
  seconds: number;
  /** True only if all fifteen levels were cleared. */
  cleared: boolean;
}

export interface SaveData {
  version: number;
  /** Highest receipt total, in minor currency units. */
  bestHaul: number;
  bestTealights: number;
  bestScore: number;
  bestLevel: number;
  runs: number;
  /** The instructions sheet auto-opens exactly once. */
  seenHow: boolean;
  prefs: SavePrefs;
}
