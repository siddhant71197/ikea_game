/**
 * ══════════════════════════════════════════════════════════════════════════
 *  EVENTS — the one-way channel out of game/, and the reason game/ has no DOM.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents (1): the import that goes the wrong way. The sim
 * needs to say "a prize was collected at tile 84" and something needs to shake
 * the screen and fire a haptic. The lazy wiring is `import { shake } from
 * '../render/juice'` inside game/, and once that line exists game/ can no longer
 * be imported by tools/ under bare Node, the layering gate fails, and the fix is
 * a refactor rather than a deletion. So game/ emits numbers and never learns who
 * listens.
 *
 * The failure this prevents (2): `navigator.vibrate` in the simulation. That one
 * call would make the sim untestable, unrepeatable and — on the frame a player
 * loses a life — indistinguishable from a hitch, because vibrate() is not free.
 * game/fx.ts emits EV.haptic with an ORDINAL into render/feedback.ts's pattern
 * table. The sim expresses intent; the presentation layer owns the device.
 *
 * The failure this prevents (3): garbage on the frame path. A listener list
 * means closures, closures at 60Hz mean minor GCs, and a minor GC mid-corner is
 * the stutter that gets reported as "the controls feel laggy". This is a
 * preallocated ring of flat records; nothing here allocates after module load.
 *
 * TWO NUMBERS, NOT A PAYLOAD. If an event needs more than (a, b) it almost
 * certainly wants to be state on an entity that whoever cares can read. Widening
 * this struct is how the no-allocation guarantee dies.
 *
 * OVERFLOW DROPS THE OLDEST AND NEVER THROWS. A full ring means a consumer
 * stopped draining — mid scene transition, or a paused tab. The newest events
 * describe the world the player is about to see; the oldest describe a world
 * that is already gone. And an input layer that throws is a black screen, which
 * is strictly worse than a missing sparkle.
 */

export const EV = {
  /** a = tile index, b = running tealight count on this floor. */
  tealight: 1,
  /** a = tile index, b = display-tag ordinal 0..3. */
  displayTag: 2,
  /** a = tile index, b = points awarded. */
  marketItem: 3,
  /** a = tile index, b = points awarded. */
  flatpack: 4,
  /** a = tile index, b = points awarded. */
  prize: 5,
  /** a = tile index, b = weight added (negative points are implied). */
  impulse: 6,
  /** a = 1 on pickup / 0 on expiry, b = seconds remaining. */
  frakta: 7,
  /** a = chaser index 0..3, b = cascade points awarded. */
  chaserEaten: 8,
  /** a = lives remaining, b = tile index where it happened. */
  lifeLost: 9,
  /** a = tile index, b = 1 if it was the last of the run's glassware. */
  glassBroke: 10,
  /** a = tile index of the bridge, b = 1 if it opened / 0 if it closed. */
  bridgeOpen: 11,
  /** a = station tile index, b = item ordinal that was printed into the slip. */
  lookupDone: 12,
  /** a = final haul in minor units, b = floors completed. */
  checkout: 13,
  /** a = reason ordinal, b = tile index. The wrong bin, the closed till. */
  refused: 14,
  /** a = entry tile index, b = exit tile index. */
  shortcut: 15,
  /** a = JUICE.haptic ordinal, b = unused. NEVER a vibrate() call. */
  haptic: 16,
} as const;

export type EventKind = (typeof EV)[keyof typeof EV];

export interface GameEvent {
  kind: number;
  a: number;
  b: number;
}

/**
 * One frame's worth, generously sized. A single fixed step can realistically
 * emit a FRAKTA cascade of four chasers plus their four haptics plus a sweep
 * bonus; 128 is several times the worst case we can construct.
 */
const CAPACITY = 128;

const ring: GameEvent[] = new Array<GameEvent>(CAPACITY);
for (let i = 0; i < CAPACITY; i++) ring[i] = { kind: 0, a: 0, b: 0 };

/** Index of the oldest queued event. */
let head = 0;
let count = 0;
let dropped = 0;

/** Record an event. Never throws; see the header on overflow. */
export function emit(kind: EventKind, a = 0, b = 0): void {
  if (count === CAPACITY) {
    // Evict the oldest to make room. head advances, count stays at CAPACITY.
    head = head + 1 === CAPACITY ? 0 : head + 1;
    count--;
    dropped++;
  }
  let tail = head + count;
  if (tail >= CAPACITY) tail -= CAPACITY;
  const e = ring[tail]!;
  e.kind = kind;
  e.a = a;
  e.b = b;
  count++;
}

/**
 * Consume every queued event, oldest first.
 *
 * The record is POPPED BEFORE the callback runs and its three fields are read
 * into locals first, so a consumer that emits while draining (fx.ts turning an
 * EV.prize into an EV.haptic is exactly this) cannot corrupt the ring or see a
 * record it already handled. The CAPACITY guard bounds that re-entrancy: a
 * consumer that emits one event per event handled terminates instead of
 * spinning the frame away.
 */
export function drain(cb: (kind: number, a: number, b: number) => void): void {
  let guard = 0;
  while (count > 0 && guard < CAPACITY) {
    const e = ring[head]!;
    const kind = e.kind;
    const a = e.a;
    const b = e.b;
    head = head + 1 === CAPACITY ? 0 : head + 1;
    count--;
    guard++;
    cb(kind, a, b);
  }
}

/** Discard without consuming. Called on scene teardown and on a fresh run, so a
 *  life lost on the last floor cannot sparkle over the first frame of the next. */
export function clearEvents(): void {
  head = 0;
  count = 0;
}

/** How many are queued. Consumers should not need this; tools/ does. */
export function eventCount(): number {
  return count;
}

/** Debug only: a non-zero value means CAPACITY is too small, or a consumer
 *  stopped draining. Both are bugs, and neither is visible without this. */
export function droppedEvents(): number {
  return dropped;
}
