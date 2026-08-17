/**
 * ══════════════════════════════════════════════════════════════════════════
 *  TUNING — every number that decides how the store FEELS.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * No other file may contain a gameplay literal. This file imports nothing but
 * core/types, and it must NEVER import theme.ts: a brand string in here would
 * make a re-skin able to change the simulation. check-layering.mjs and
 * check-brand.mjs exist to prevent exactly that.
 *
 * SPEEDS ARE IN TILES PER SECOND, NOT PIXELS. There is ONE maze and no camera,
 * so the cell is a constant — but authoring in pixels would still be wrong,
 * because the unit that maze navigation IS is junctions reached per second.
 * Tiles/sec survives any later change to the layout bands; pixels would not.
 *
 * ONE MAZE, FIFTEEN LEVELS. Every scrap of difficulty in this game comes from
 * LEVELS below and nothing else — no second layout, no hidden rules, no code
 * path that only runs after level 8. If a level feels wrong, the fix is a
 * number in this file.
 */

export const REF = { W: 720, H: 1280 } as const;

export const LOOP = { stepSec: 1 / 60, maxFrameDt: 0.05, maxStepsPerFrame: 3 } as const;

export const RENDER = {
  maxDpr: 2.5,
  slowFrameMs: 20,
  slowFrameStreak: 60,
  scaleLadder: [1, 0.85, 0.72] as const,
} as const;

// ─── Layout bands ───────────────────────────────────────────────────────────

/**
 * The vertical budget. Every band is a multiple of 8 reference units (the 4px
 * IKEA base grid at our 1.5x scale), and they sum to exactly REF.H:
 *
 *   88 + 128 + 680 + 384 = 1280
 *
 * Deleting the shopping-list card and the weight meter freed 168 units. All of
 * it went to the thumbstick band and NONE of it to the maze, on purpose.
 *
 * WHY THE MAZE BAND MAY NOT GROW. cellSizeFor() takes the SMALLER of the two
 * constraints. On the narrowest realistic phone (20:9) the width constraint is
 *   (576 - 2*12) / 13 = 552 / 13 = 42.46
 * while the height constraint is mazeH / 17. At mazeH = 680 that is 40.0, so
 * HEIGHT binds and the cell is 40 on every device — wide phone, tall phone,
 * tablet. Push mazeH past ~721 and 42.46 becomes the smaller number on tall
 * phones only: the cell, and therefore every tiles/sec speed converted through
 * pxPerSec(), would silently differ by device. A level-15 chase would be a
 * different game on a 20:9 handset. 680 keeps the maze pixel-identical
 * everywhere and only widens the blue apron.
 */
export const UI = {
  mastheadH: 88,
  hudH: 128,
  mazeH: 680,
  padBandH: 384,
  /** Minimum gutter between the plan and the screen edge on the narrowest phone. */
  mazeMarginX: 12,

  /** The bottom band the D-pad is laid out in. */

  // The D-pad, restored. Four square pads in a plus around a decorative hub.
  /** One square arrow pad, in reference units. */
  dpadPad: 96,
  dpadGap: 8,
  /** Invisible hit expansion per side. Thumbs are imprecise. */
  dpadSlop: 20,
  dpadCentreY: 1080,
  /** From the field edge to the cluster edge. */
  dpadMarginX: 40,
} as const;

export const MAZE = {
  /** Top of the play field, in reference units: masthead + HUD. */
  top: UI.mastheadH + UI.hudH,
  height: UI.mazeH,
  /**
   * THE NO-CAMERA BUDGET.
   *
   * Viewport maps screen HEIGHT onto REF.H and lets width fall out, so the
   * narrowest realistic phone (20:9) gives fieldW = 1280 * 9/20 = 576, NOT 720.
   * Sizing a grid against 720 is the mistake that silently needs a camera on a
   * tall phone. Everything below derives from 576.
   */
  worstFieldW: 576,
  /**
   * Below this a tealight is under 6 CSS px and stops reading as an object.
   * It is the reason the grid ceiling is 13x17 and not something roomier.
   */
  cellMin: 40,
  cellMax: 46,
  /** Ceilings, derived: floor(552 / 40) and floor(680 / 40). */
  colsMax: 13,
  rowsMax: 17,
} as const;

// ─── Movement ───────────────────────────────────────────────────────────────

export const MOVE = {
  /**
   * ~3 tiles of lookahead on a flick. Classic Pac-Man buffers FOREVER, which
   * produces the "why did I just turn?" moment two junctions later.
   */
  bufferSec: 0.45,
  /**
   * Fraction of a cell either side of centre in which a perpendicular turn is
   * legal. The turn SNAPS the cross-axis offset to 0 — that one line is the
   * entire cornering feel, and 13 reference units is invisible at 60Hz.
   */
  cornerTolFrac: 0.34,
  /** Tunnel transit. Invulnerable — you are IN the tunnel. */
  doorwayTransitSec: 0.25,
} as const;

export const SWIPE = {
  /** REFERENCE units, not CSS px — thresholds must not vary by device. */
  minDist: 26,
  minSpeed: 220,
  tapMaxDist: 18,
  tapMaxMs: 240,
} as const;

// ─── Player ─────────────────────────────────────────────────────────────────

export const PLAYER = {
  baseTilesPerSec: 6.6, lives: 3,
  deathFreezeSec: 1.6, respawnInvulnSec: 1.2,
  contactFrac: 0.62, chompSec: 0.26,
} as const;

// ─── Chasers ────────────────────────────────────────────────────────────────

export const CHASER = {
  /** runaway, restock, queue, sign — multipliers on the level's ghost speed. */
  speedOffset: [1.0, 0.98, 0.96, 0.93] as const,
  elroyMult: [1.0, 1.06, 1.12] as const,
  eatenTilesPerSec: 12.0,
  restockLeadTiles: 4,     // Pinky's constant
  signShyTiles: 8,         // Clyde's constant
  houseBobUnitsPerSec: 26,
  /** Scatter corners as [col,row]; targets, never entered. */
  scatterCorner: [[11, 0], [1, 0], [11, 16], [1, 16]] as const,
} as const;

/**
 * The house. Dot counters, exactly as the arcade does it: each chaser waits on
 * its own count, and a global count takes over after a life is lost so a death
 * cannot leave the house jammed. forceSec is the deadlock breaker — stand still
 * eating nothing and they come out anyway.
 */
export const HOUSE = {
  personalDots: [[0, 12, 24], [0, 0, 20], [0, 0, 0]] as const,  // L1, L2, L3+
  globalDots: [3, 7, 13] as const,
  forceSec: [4.0, 4.0, 3.0] as const,
} as const;

// ─── Scoring ────────────────────────────────────────────────────────────────

export const SCORE = {
  dot: 10, medallion: 50,
  cascade: [200, 400, 800, 1600] as const,
  allFourBonus: 2000,
  extraLifeAt: [10000, 40000] as const,
} as const;

export const BONUS = { spawnAtDots: [30, 70] as const, liveSec: 9.5 } as const;

export const TUNNEL = { spanTiles: 3 } as const;

/**
 * The receipt gag: 1 real second = 1 store minute, admitted in the footnote.
 * Clamped so even a speedrun prints an hour-plus, because nobody is in the
 * store for eight minutes.
 */
export const RECEIPT = { storeMinutesPerSec: 1, storeMinutesMin: 72, storeMinutesMax: 599 } as const;

// ─── The fifteen levels ─────────────────────────────────────────────────────

/**
 * ONE MAZE, FIFTEEN VISITS. This table is the whole difficulty curve.
 *
 *   ghost      tiles/sec for a chaser at full chase (before speedOffset)
 *   fright     tiles/sec while frightened
 *   tunnel     tiles/sec for a chaser inside the tunnel
 *   frightSec  how long one medallion lasts
 *   flashes    warning flashes before it wears off
 *   elroy1/2   dots REMAINING at which the runaway steps up a gear
 *   bonus      index of the bonus item for this level
 *   value      what that bonus item is worth
 *
 * THE SPEED INVARIANT, RESTATED.
 *
 * The old rule was "the player is always faster than the fastest chaser". That
 * rule is now DELIBERATELY BROKEN at the top of the table, and breaking it is
 * the point of the last levels: a level-15 Elroy runaway runs
 *   6.1 * 1.12 = 6.832 tiles/sec  >  6.6
 * and it WILL run you down in a straight corridor. From there the only answers
 * are cornering, the tunnel, and the medallion — which is exactly the skill the
 * first fourteen levels were teaching. A game you can always outrun has no
 * fifteenth level in it.
 *
 * Two invariants replace it, and both hold on all fifteen rows:
 *
 *   LEVELS[i].fright < PLAYER.baseTilesPerSec * 0.65   (< 4.29)
 *     Frightened chasers must stay CATCHABLE. The medallion is the one moment
 *     the game hands back, and a frightened chaser you cannot reach turns the
 *     reward into a countdown. Worst row is L15 at 4.0.
 *
 *   LEVELS[i].tunnel < LEVELS[i].ghost * 0.6
 *     The tunnel is ALWAYS a refuge. It is the one piece of geography that
 *     works the same on level 1 and level 15, and it stops the late levels
 *     from having no answer at all. Tightest row is L1: 2.2 < 2.76.
 *
 * PLAYER SPEED IS CONSTANT ACROSS ALL FIFTEEN LEVELS. The arcade ramps Pac-Man
 * 80% -> 100% over the first few boards, and that ramp is the worst part of
 * playing it today: the early levels feel sluggish for no reason the player can
 * name. Two better reasons to hold at 6.6 — cornering (MOVE.cornerTolFrac and
 * the buffer) was tuned at 6.6 and only feels right there, and the fiction is
 * that THE STORE GETS BUSIER, not that you get faster. Everything that changes
 * is on the other side of the encounter, which is the honest reading.
 */
export const LEVELS = [
  { ghost: 4.6, fright: 2.8, tunnel: 2.2, frightSec: 8.0, flashes: 5, elroy1: 30, elroy2: 15, bonus: 0, value: 100 },
  { ghost: 4.8, fright: 2.9, tunnel: 2.3, frightSec: 7.0, flashes: 5, elroy1: 32, elroy2: 16, bonus: 1, value: 200 },
  { ghost: 5.0, fright: 3.0, tunnel: 2.4, frightSec: 6.5, flashes: 5, elroy1: 34, elroy2: 17, bonus: 1, value: 200 },
  { ghost: 5.1, fright: 3.1, tunnel: 2.4, frightSec: 6.0, flashes: 4, elroy1: 36, elroy2: 18, bonus: 2, value: 300 },
  { ghost: 5.2, fright: 3.2, tunnel: 2.5, frightSec: 5.5, flashes: 4, elroy1: 38, elroy2: 19, bonus: 2, value: 300 },
  { ghost: 5.3, fright: 3.3, tunnel: 2.6, frightSec: 5.0, flashes: 4, elroy1: 40, elroy2: 20, bonus: 3, value: 500 },
  { ghost: 5.4, fright: 3.4, tunnel: 2.6, frightSec: 4.5, flashes: 4, elroy1: 42, elroy2: 21, bonus: 3, value: 500 },
  { ghost: 5.5, fright: 3.5, tunnel: 2.7, frightSec: 4.0, flashes: 3, elroy1: 44, elroy2: 22, bonus: 4, value: 700 },
  { ghost: 5.6, fright: 3.6, tunnel: 2.8, frightSec: 3.5, flashes: 3, elroy1: 46, elroy2: 23, bonus: 4, value: 700 },
  { ghost: 5.7, fright: 3.7, tunnel: 2.8, frightSec: 3.2, flashes: 3, elroy1: 48, elroy2: 24, bonus: 5, value: 1000 },
  { ghost: 5.8, fright: 3.8, tunnel: 2.9, frightSec: 3.0, flashes: 3, elroy1: 50, elroy2: 25, bonus: 5, value: 1000 },
  { ghost: 5.9, fright: 3.8, tunnel: 3.0, frightSec: 2.8, flashes: 2, elroy1: 52, elroy2: 26, bonus: 6, value: 1500 },
  { ghost: 6.0, fright: 3.9, tunnel: 3.0, frightSec: 2.5, flashes: 2, elroy1: 54, elroy2: 27, bonus: 6, value: 1500 },
  { ghost: 6.0, fright: 3.9, tunnel: 3.1, frightSec: 2.2, flashes: 2, elroy1: 56, elroy2: 28, bonus: 7, value: 2000 },
  { ghost: 6.1, fright: 4.0, tunnel: 3.2, frightSec: 2.0, flashes: 2, elroy1: 58, elroy2: 29, bonus: 8, value: 3000 },
] as const;

/**
 * Scatter/chase, alternating seconds, -1 = the final endless chase. Indexed by
 * tier band, not by level: six bands across fifteen levels means the rhythm
 * changes rarely enough that a player can learn it.
 */
export const WAVES = [
  [7, 18, 7, 18, 5, 20, 5, -1],  // levels 1-3
  [6, 20, 6, 20, 5, 22, 5, -1],  // 4-6
  [5, 22, 5, 22, 4, 24, 4, -1],  // 7-9
  [5, 24, 5, 24, 4, 26, 4, -1],  // 10-11
  [4, 26, 4, 26, 3, -1],         // 12-13
  [4, 28, 4, 28, 3, -1],         // 14-15
] as const;

// ─── Juice ──────────────────────────────────────────────────────────────────

export const JUICE = {
  shake: {
    decayPerSec: 1.9,
    maxOffset: 12,
    maxRotationRad: (0.8 * Math.PI) / 180,
    noiseHz: 22,
    maxAddPerFrame: 0.35,
    tealight: 0,
    chaserEaten: 0.22,
    lifeLost: 0.8,
    glassBroke: 0.55,
  },
  hitStop: { lifeLostMs: 140, glassBrokeMs: 90, wrongBinMs: 0 },
  /**
   * Ordinals into render/feedback.ts's pattern table. game/ NEVER vibrates.
   * The ordinals are NOT renumbered when an entry is dropped — they name rows
   * in that table, and closing the gaps would silently repoint the survivors.
   */
  haptic: {
    minGapMs: 60,
    chaserEaten: 6,
    lifeLost: 7,
    checkout: 9,
    refused: 10,
  },
  particles: { globalCap: 180, perPickup: 8, perPrize: 18 },
} as const;

// ─── Derived helpers — the ONE place each derivation lives ──────────────────

/**
 * Whole-maze-on-screen is non-negotiable, so the CELL varies, not the camera.
 *
 * With the bands above this returns exactly 40 for the 13x17 grid on EVERY
 * device: the height constraint binds at 680/17 = 40.0 and the width constraint
 * never drops below 42.46 (see UI). The maze is pixel-identical everywhere and
 * only the blue apron widens.
 */
export function cellSizeFor(cols: number, rows: number, fieldW: number): number {
  const usable = fieldW - UI.mazeMarginX * 2;
  const c = Math.min(usable / cols, MAZE.height / rows);
  return c < MAZE.cellMin ? MAZE.cellMin : c > MAZE.cellMax ? MAZE.cellMax : c;
}

/** tiles/sec -> reference units/sec. EVERY speed in the game goes through here. */
export function pxPerSec(tilesPerSec: number, cell: number): number {
  return tilesPerSec * cell;
}
