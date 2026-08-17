import { HOUSE, LEVELS, WAVES } from '../config/tuning';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  LEVEL — the tier lookup, in ONE place, clamped at both ends.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents: `LEVELS[level - 1]` written at the call site.
 *
 * It is correct for fourteen of the fifteen rows and then it is not. Reach
 * level 16 — which this game explicitly allows, because the fifteenth row is a
 * plateau and not a wall — and every one of those call sites reads `undefined`.
 * Under `noUncheckedIndexedAccess` the compiler makes you write `?? something`,
 * and the something each site invents is different: one falls back to row 0
 * (the game gets EASIER at level 16), one falls back to a zero-filled literal
 * (chasers stop moving), one crashes. None of them throw at the boundary, so
 * the bug is reported as "the chasers went weird after a long run".
 *
 * The tier bands are the second half of the same problem. WAVES is indexed by
 * BAND (six bands over fifteen levels), HOUSE.personalDots by a THREE-entry
 * band, HOUSE.forceSec by the same three — three different mappings from the
 * same input, and every one of them is an off-by-one waiting to happen. They
 * live here, next to each other, where they can be read against each other.
 *
 * Everything below is a pure function of `level`. No state, no caching: this is
 * called on level start and on the odd chaser update, never in a hot loop, and
 * a cache would only add a way for the level and the params to disagree.
 */

export interface LevelParams {
  ghost: number;
  fright: number;
  tunnel: number;
  frightSec: number;
  flashes: number;
  elroy1: number;
  elroy2: number;
  bonus: number;
  value: number;
}

/** Fifteen rows. Anything past it plays the fifteenth row forever. */
const MAX_LEVEL = LEVELS.length;

/**
 * Which WAVES band each level uses, indexed by level - 1. Written out rather
 * than derived, because the bands are NOT uniform (3,3,3,2,2,2) and arithmetic
 * that happens to fit them would silently mis-band the day a band is resized.
 */
const WAVE_BAND: readonly number[] = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 5];

/** 1..MAX_LEVEL. NaN and junk land on 1 rather than propagating. */
function clampLevel(level: number): number {
  const n = Math.floor(level);
  if (!(n >= 1)) return 1;
  return n > MAX_LEVEL ? MAX_LEVEL : n;
}

/** The three-entry house band: level 1, level 2, level 3 and up. */
function houseBand(level: number): number {
  const n = clampLevel(level);
  return n >= 3 ? 2 : n - 1;
}

/**
 * A fresh flat object per call, deliberately: the LEVELS rows are `as const`
 * and handing one out would let a caller's stray write edit the difficulty
 * curve for the rest of the process.
 */
export function levelParams(level: number): LevelParams {
  const row = LEVELS[clampLevel(level) - 1] ?? LEVELS[0];
  return {
    ghost: row.ghost,
    fright: row.fright,
    tunnel: row.tunnel,
    frightSec: row.frightSec,
    flashes: row.flashes,
    elroy1: row.elroy1,
    elroy2: row.elroy2,
    bonus: row.bonus,
    value: row.value,
  };
}

/** Alternating scatter/chase seconds; -1 is the final endless chase. */
export function waveTable(level: number): readonly number[] {
  const band = WAVE_BAND[clampLevel(level) - 1] ?? 0;
  return WAVES[band] ?? WAVES[0];
}

/** Per-chaser dot counts that release the house, indexed by chaser index. */
export function houseDots(level: number): readonly number[] {
  return HOUSE.personalDots[houseBand(level)] ?? HOUSE.personalDots[0];
}

/** The deadlock breaker: eat nothing for this long and the house opens anyway. */
export function forceSec(level: number): number {
  return HOUSE.forceSec[houseBand(level)] ?? HOUSE.forceSec[0];
}
