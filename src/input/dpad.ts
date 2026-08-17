/**
 * ══════════════════════════════════════════════════════════════════════════
 *  D-PAD — four square pads, one captured thumb.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The stick that briefly stood here is gone. What survives from it is the two
 * failures it documented that were never about analogue input at all — they are
 * about the join between a continuous thumb and a grid-locked game, and a pad
 * sits on that same join.
 *
 * FAILURE 1 — THE RELEASE THAT STOPS YOU.
 * `heldDir` is a STATE, not an event: `play.ts` re-arms it into the player on
 * every fixed step. A press sets it and a LIFT DOES NOT CLEAR IT. You never
 * stand still in a Pac-Man, and lifting your thumb does not stop the trolley —
 * it carries on to the next wall, exactly as releasing an arrow key does.
 * Clearing on release makes every lift a full stop, and it is the single most
 * common way an on-screen pad feels broken. Only `reset()` clears it.
 *
 * FAILURE 2 — THE PAD THAT ONLY ACCEPTS TAPS.
 * A thumb rolls between pads without leaving the glass. So the pads are fed
 * from a CAPTURED POINTER STREAM, not from taps: `down` claims the pointer and
 * every `move` re-tests which pad it is over, so sliding from up to left turns
 * without a lift. That one behaviour is most of whether a canvas D-pad feels
 * good.
 *
 * THE HUB IS DECORATIVE AND IS NEVER HIT-TESTED. Its rect overlaps the inner
 * slop of all four pads, so letting it answer would delete the slop in exactly
 * the place a thumb rolls through. Where two slopped pads overlap, the nearest
 * pad centre wins.
 *
 * This owns no listeners. It is fed from `Controls.onPointer`, so there is
 * still exactly one owner of the gesture stream.
 */

import type { Dir, PointerKind } from '../core/types';
import { DIR } from '../core/types';
import { REF, UI } from '../config/tuning';

/**
 * Kept local rather than imported from `render/ui`. The layering gate would
 * allow that import, but a control that describes its own geometry can be
 * tested with no renderer in the room — and the shape is structural, so the
 * renderer's `Rect` and this one interchange for free.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Outward unit vector per Dir. Index 0 (the hub) points nowhere. */
const ARM_X: readonly number[] = [0, 0, -1, 0, 1];
const ARM_Y: readonly number[] = [0, -1, 0, 1, 0];

export class DPad {
  /**
   * Five squares, INDEXED BY DIR so the renderer and the hit test agree by
   * construction. Index 0 is the hub. Allocated once and mutated in place — a
   * layout change must never hand the renderer a new array mid-frame.
   */
  readonly rects: readonly Rect[] = [
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 0 },
  ];

  /** Cluster centre, in reference units. Set by `layout`. */
  cx = 0;
  cy: number = UI.dpadCentreY;

  /** Which pad is under the thumb right now. The renderer reads it. */
  pressedDir: Dir = DIR.NONE;

  /** What the game reads, every fixed step. A STATE, never an event. */
  heldDir: Dir = DIR.NONE;

  private activeId = -1;

  /**
   * Place the cluster. `right` mirrors it for a right-handed thumb.
   *
   * The cluster sits on ONE HALF of the field on purpose: the other half stays
   * unclaimed so a flick there is still read as a swipe by `Controls`. That
   * second input path is what saves a player who never realises the pad is a
   * control — and on a first play, some fraction of them will not.
   */
  layout(fieldW: number, right: boolean): void {
    const step = UI.dpadPad + UI.dpadGap;
    const half = step + UI.dpadPad / 2; // half the 3x3 cluster
    this.cx = right ? fieldW - UI.dpadMarginX - half : UI.dpadMarginX + half;
    this.cy = Math.min(UI.dpadCentreY, REF.H - half - 24);

    const pad = UI.dpadPad;
    for (let d = 0; d <= 4; d++) {
      const r = this.rects[d]!;
      r.w = pad;
      r.h = pad;
      r.x = this.cx + ARM_X[d]! * step - pad / 2;
      r.y = this.cy + ARM_Y[d]! * step - pad / 2;
    }
  }

  /**
   * Which pad a point lands on, slop included, or DIR.NONE.
   *
   * The hub is skipped entirely (see the header). Slopped pads overlap at the
   * diagonals, so a point inside two of them resolves to the NEAREST PAD
   * CENTRE — a deterministic tie-break, rather than whichever direction the
   * loop happened to reach first.
   */
  hit(x: number, y: number): Dir {
    let best: Dir = DIR.NONE;
    let bestD2 = Infinity;
    for (let d = 1; d <= 4; d++) {
      const r = this.rects[d]!;
      if (
        x < r.x - UI.dpadSlop ||
        x > r.x + r.w + UI.dpadSlop ||
        y < r.y - UI.dpadSlop ||
        y > r.y + r.h + UI.dpadSlop
      ) {
        continue;
      }
      const dx = x - (r.x + r.w / 2);
      const dy = y - (r.y + r.h / 2);
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = d as Dir;
      }
    }
    return best;
  }

  /**
   * Feed one pointer event. Returns true when the pad CLAIMED it.
   *
   * The caller uses that return to suppress the swipe recogniser for this
   * pointer, and only for this pointer — a claim-everything version would
   * disable swiping across the whole game, which is a bug this codebase has
   * already shipped once.
   */
  handle(kind: PointerKind, id: number, x: number, y: number): boolean {
    if (kind === 'down') {
      if (this.activeId !== -1) return false;
      const d = this.hit(x, y);
      if (d === DIR.NONE) return false;
      this.activeId = id;
      this.pressedDir = d;
      this.heldDir = d;
      return true;
    }

    if (id !== this.activeId) return false;

    if (kind === 'move') {
      // FAILURE 2: the captured thumb re-tests on every move, so a roll from
      // one pad to the next turns without a lift. Sliding into the gap only
      // drops the PRESSED highlight; the held direction stands.
      const d = this.hit(x, y);
      this.pressedDir = d;
      if (d !== DIR.NONE) this.heldDir = d;
      return true;
    }

    // up | cancel. A cancelled pointer is a released pointer: iOS steals the
    // stream on an edge swipe and there is no way to distinguish that from a
    // lift, so both must leave the pad in a sane state rather than stuck on.
    this.release();
    return true;
  }

  private release(): void {
    this.activeId = -1;
    this.pressedDir = DIR.NONE;
    // FAILURE 1: heldDir is deliberately KEPT. See the header.
  }

  /** Hard reset — a life lost, a level change, a scene swap. */
  reset(): void {
    this.release();
    this.heldDir = DIR.NONE;
  }
}
