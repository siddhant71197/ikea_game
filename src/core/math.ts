/**
 * ══════════════════════════════════════════════════════════════════════════
 *  MATH — the arithmetic the frame loop is allowed to run.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents: a helper that returns a fresh object. `{x, y}` out
 * of a per-frame utility is 60 allocations a second per call site, and the
 * symptom is not a leak — it is a minor GC every few seconds that lands as a
 * dropped frame in the middle of a corner. So nothing here returns an object, an
 * array, or a closure, with exactly two documented exceptions below.
 *
 * ─── makeRng returns a closure ON PURPOSE ─────────────────────────────────
 * The obvious shape — a module-level `rng()` — is the bug. The simulation seeds
 * its RNG from the run seed so a floor is reproducible; the cosmetic layer pulls
 * from an RNG too, for particle jitter and speckle. If those share one stream,
 * the number of particles the renderer happened to spawn last frame shifts the
 * sim's next draw, and a "seeded" replay diverges from the run it recorded.
 * Whether a replay reproduces then depends on the frame rate of the machine
 * replaying it, which is not a bug anyone enjoys chasing. Two independent
 * streams must be possible, so this is a factory, never a singleton.
 *
 * ─── mix() allocates, and is BAKE-TIME ONLY ───────────────────────────────
 * It parses and formats `#rrggbb` strings, so it allocates. Every room-set
 * keyline in the game is derived from its department tint through this function
 * ONCE, at bake time, into a preallocated table. Calling it from a draw call is
 * the one misuse this file cannot defend against, so it is called out here.
 *
 * This file imports NOTHING but core/types-adjacent primitives, which is what
 * lets tools/ run the engine headless: no `Math.random`, no `performance`, no
 * `window`.
 */

export const TAU = Math.PI * 2;

// ─── Scalars ────────────────────────────────────────────────────────────────

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Move `cur` toward `target` at `rate` units per second, never overshooting.
 *
 * Linear and dt-scaled rather than the usual `cur += (target - cur) * 0.1`:
 * the exponential form is frame-rate dependent, so a 90Hz phone would settle
 * faster than a 60Hz one and every timing this feeds would be subtly different
 * per device. We run a fixed step, but this is also called from render-side
 * smoothing where dt is real, and one function that is correct in both places is
 * worth more than two that disagree.
 */
export function approach(cur: number, target: number, rate: number, dt: number): number {
  const step = rate * dt;
  const d = target - cur;
  if (d > step) return cur + step;
  if (d < -step) return cur - step;
  return target;
}

// ─── Easing ─────────────────────────────────────────────────────────────────

export function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

/** Overshoots past 1 and settles back. The pop on a picked-up flatpack. */
export function easeOutBack(t: number, overshoot = 1.7): number {
  const c = overshoot + 1;
  const u = t - 1;
  return 1 + c * u * u * u + overshoot * u * u;
}

export function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) * (-2 * t + 2) / 2;
}

// ─── Deterministic randomness ───────────────────────────────────────────────

/**
 * Mulberry32. See the header for why this is a factory and not a singleton.
 *
 * 32-bit integer state, one multiply-xor round, no dependence on Math.random —
 * which means a floor generated from seed N is byte-identical in the browser and
 * under bare Node, and tools/ can therefore replay a run that a player reported.
 */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return function rng(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randRange(rng: () => number, lo: number, hi: number): number {
  return lo + (hi - lo) * rng();
}

/** Inclusive on both ends. */
export function randInt(rng: () => number, lo: number, hi: number): number {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/**
 * Stateless deterministic hash of one integer → [0, 1).
 *
 * For per-object cosmetic detail — which way a shelf's speckle leans, the phase
 * of a tealight's flicker — that must be stable frame to frame. Storing an RNG
 * per entity would be state that has to be reset, serialised and kept in sync;
 * hashing the tile index instead is stable by construction and costs nothing.
 * It does NOT consume either RNG stream, which is the point.
 */
export function hash01(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ─── Colour (BAKE TIME ONLY — see header) ───────────────────────────────────

function hexChannel(hex: string, index: number): number {
  const start = 1 + index * 2;
  const v = parseInt(hex.slice(start, start + 2), 16);
  return v >= 0 && v <= 255 ? v : 0;
}

function toHex2(v: number): string {
  const i = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
  return i < 16 ? '0' + i.toString(16) : i.toString(16);
}

/**
 * Blend two `#rrggbb` strings. `t = 0` is hexA, `t = 1` is hexB.
 *
 * Every room-set keyline is `mix(department.tint, ink, k)` — derived rather than
 * authored, because sixteen hand-picked keylines is sixteen chances for one of
 * them to be the wrong hue at 3am, and a re-skin that changes a tint would leave
 * the hand-picked keyline pointing at the old palette.
 *
 * Malformed input degrades to black channels rather than throwing: a bad colour
 * should look wrong on screen where someone will see it, not take down the bake.
 */
export function mix(hexA: string, hexB: string, t: number): string {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const r = lerp(hexChannel(hexA, 0), hexChannel(hexB, 0), k);
  const g = lerp(hexChannel(hexA, 1), hexChannel(hexB, 1), k);
  const b = lerp(hexChannel(hexA, 2), hexChannel(hexB, 2), k);
  return '#' + toHex2(r) + toHex2(g) + toHex2(b);
}
