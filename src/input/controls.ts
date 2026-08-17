import { SWIPE } from '../config/tuning';
import { DIR } from '../core/types';
import type { Dir, Intent, PointerKind } from '../core/types';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  CONTROLS — raw pointers and keys in, semantic Intents out. One owner.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents (1): two listeners on the same element. The moment a
 * menu scene registers its own `pointerdown` alongside this one, every tap is
 * handled twice, the two handlers race for the `preventDefault` that suppresses
 * pull-to-refresh and double-tap zoom, and the bug only reproduces on the device
 * that happens to dispatch them in the other order. So there is exactly ONE
 * owner of the gesture stream for the whole app, and menus are FORWARDED to
 * through `onPointer` in reference units rather than registering anything.
 *
 * The failure this prevents (2): one gesture, two intents. A diagonal flick
 * crosses the distance threshold on BOTH axes; without a latch the shopper turns
 * left and then immediately up from a single motion, which reads as the game
 * misfiring, because it is. The recogniser latches the instant it fires and
 * stays spent until the pointer lifts. Nobody deliberately chains two swipes
 * inside one press, so the latch costs nothing real.
 *
 * The failure this prevents (3): a threshold that means different things on
 * different phones. Every SWIPE number is in REFERENCE units and everything is
 * converted through RefSpace before it is compared, so `minDist: 26` is the same
 * fraction of the maze on a 5" phone and on a tablet. Comparing raw CSS pixels
 * would make the same flick a swipe on one device and a tap on another.
 *
 * The failure this prevents (4): the held direction that decays. Holding right
 * on a keyboard or a D-pad must mean right FOREVER, including through the
 * junction you arrive at two seconds later. A `keydown` that emits once and
 * relies on MOVE.bufferSec is a shopper who stops turning after 0.45s of a held
 * key. So a held key re-arms every single frame, via pumpHeld() below.
 *
 * ─── Pointer Events only ──────────────────────────────────────────────────
 * No mouse path, no touch path, no `'ontouchstart' in window`. A codebase with
 * both has two input systems and only ever tests one of them; the divergence
 * shows up as a desktop-only or mobile-only bug months later.
 *
 * ─── iOS left-edge back-swipe (unfixable) ─────────────────────────────────
 * Safari on iOS reserves roughly the leftmost 20px for its interactive back
 * gesture. There is no API — not `touch-action`, not preventDefault on a
 * non-passive listener, not pointer capture — that reliably takes it back on a
 * page that is not an installed PWA. A rightward swipe that STARTS inside that
 * strip may never reach us, or may be cancelled halfway. So a stolen pointer
 * (pointercancel, or a lost capture) is treated as a CANCEL and emits nothing:
 * guessing an intent from a half-seen gesture walks the shopper into a chaser
 * they never steered toward, and a dropped input is far cheaper than a phantom
 * one. Losing capture is handled identically, because from here they are the
 * same event — something else took the finger.
 */

/**
 * The subset of the viewport that input needs: client pixels → reference units.
 *
 * DECLARED HERE, STRUCTURALLY, rather than imported from render/canvas. Viewport
 * satisfies this by having the right two methods, and no import ever crosses
 * from input/ to render/. That is the whole reason the D-pad can be unit-tested
 * and the input layer can be driven by a recorded gesture log with no canvas in
 * the process at all.
 */
export interface RefSpace {
  toRefX(clientX: number): number;
  toRefY(clientY: number): number;
}

/**
 * Capacity of the fixed intent buffer. Drained every frame by pumpHeld(), so
 * more than one or two entries already means the frame loop has stalled.
 */
const CAP = 8;

export class Controls {
  /**
   * Preallocated at construction and thereafter only ever OVERWRITTEN. A
   * pointermove during a fast flick fires 120 times a second; an input handler
   * that touches the allocator on that path is a GC scheduled for mid-corner.
   */
  private readonly ring: Intent[];
  private head = 0;
  private n = 0;

  private el: HTMLElement | null = null;
  private prevTouchAction = '';

  /** -1 when idle. Only the FIRST finger down steers; a second thumb resting on
   *  the screen must never be able to take over mid-round. */
  private activeId = -1;
  private startX = 0;
  private startY = 0;
  private startT = 0;
  private latched = false;

  /** Per-direction key state, indexed by Dir. Tracked as a set rather than a
   *  single value so that releasing D while A is still down falls back to left
   *  instead of to nothing — which is what a player rolling their fingers across
   *  the keys is actually asking for. */
  private readonly keyDown = new Uint8Array(5);
  private heldKey: Dir = DIR.NONE;

  /** Semantic direction requests. Fired from pumpHeld(), on the frame boundary,
   *  never from inside a DOM handler — so the simulation is never re-entered
   *  halfway through a step by an OS-scheduled event. */
  onIntent: ((dir: Dir, held: boolean) => void) | null = null;

  /**
   * Raw pointer tap-through in REFERENCE units, for everything that is not a
   * direction: menu buttons, the settings sheet, and the on-screen D-pad — which
   * owns no listeners of its own precisely because this exists.
   */
  onPointer: ((kind: PointerKind, id: number, x: number, y: number, t: number) => void) | null =
    null;

  constructor(private readonly space: RefSpace) {
    this.ring = new Array<Intent>(CAP);
    for (let i = 0; i < CAP; i++) this.ring[i] = { dir: DIR.NONE, held: false };
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────

  attach(el: HTMLElement): void {
    this.detach();
    this.el = el;

    // Without this the browser claims the gesture as a scroll after ~10px and
    // simply stops delivering pointermove, so every swipe past the threshold is
    // the one that never arrives. touch-action is the only thing that prevents
    // it; preventDefault alone is too late by then.
    this.prevTouchAction = el.style.touchAction;
    el.style.touchAction = 'none';

    // Non-passive on purpose: these handlers preventDefault to suppress scroll,
    // pull-to-refresh and double-tap zoom, and a passive listener is forbidden
    // from doing that. It costs the browser its scroll fast path, which is worth
    // nothing on a full-screen canvas that never scrolls.
    el.addEventListener('pointerdown', this.onDown, { passive: false });
    el.addEventListener('pointermove', this.onMove, { passive: false });
    el.addEventListener('pointerup', this.onUp, { passive: false });
    el.addEventListener('pointercancel', this.onCancel, { passive: false });
    el.addEventListener('lostpointercapture', this.onLostCapture, { passive: false });
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp, { passive: false });
    // Alt-tabbing away with a key held never delivers the keyup, and the shopper
    // walks into a wall until the player presses and releases that key again.
    window.addEventListener('blur', this.onBlur, { passive: false });
  }

  detach(): void {
    const el = this.el;
    if (el) {
      el.removeEventListener('pointerdown', this.onDown);
      el.removeEventListener('pointermove', this.onMove);
      el.removeEventListener('pointerup', this.onUp);
      el.removeEventListener('pointercancel', this.onCancel);
      el.removeEventListener('lostpointercapture', this.onLostCapture);
      el.style.touchAction = this.prevTouchAction;
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.el = null;
    this.activeId = -1;
    this.latched = false;
    this.head = 0;
    this.n = 0;
    this.clearKeys();
  }

  // ── Frame pump ──────────────────────────────────────────────────────────

  /**
   * Called once per frame by the game loop. Two jobs, and they belong together:
   *
   *  1. Flush every gesture intent queued since the last frame, in order.
   *  2. RE-ARM the held key. A held direction is not an event, it is a state,
   *     and a state has to be restated every frame or the buffer it lives in
   *     expires (MOVE.bufferSec) and the shopper stops turning at junctions
   *     while the player is still holding the key. See failure (4) in the
   *     header.
   *
   * The queue is drained even when nobody is listening. Retaining intents across
   * a scene change and then replaying the backlog fires a burst of stale moves
   * on the first frame of the next floor, which is strictly worse than losing
   * inputs nobody was there to receive.
   */
  pumpHeld(): void {
    const cb = this.onIntent;
    while (this.n > 0) {
      const it = this.ring[this.head]!;
      const dir = it.dir;
      const held = it.held;
      this.head = this.head + 1 === CAP ? 0 : this.head + 1;
      this.n--;
      if (cb) cb(dir, held);
    }
    if (cb && this.heldKey !== DIR.NONE) cb(this.heldKey, true);
  }

  /** The direction the keyboard is currently holding, or DIR.NONE. */
  get heldKeyDir(): Dir {
    return this.heldKey;
  }

  /**
   * Spend the current gesture without emitting anything.
   *
   * The D-pad claims a pointer that lands on it, and a thumb sliding from the
   * left pad to the right pad travels ~250 reference units — far past
   * SWIPE.minDist. Without this the same motion produces a D-pad direction AND a
   * swipe direction, which happen to agree today and will stop agreeing the
   * moment either recogniser is tuned. The claimant calls this; pointer
   * FORWARDING continues, so the D-pad keeps receiving move/up as normal.
   */
  cancelGesture(): void {
    this.latched = true;
  }

  // ── Intent queue ────────────────────────────────────────────────────────

  private emit(dir: Dir, held: boolean): void {
    if (this.n === CAP) {
      // Drop the OLDEST. A full queue means the frame loop stalled; the newest
      // request is the one the player still wants, the oldest describes a
      // junction they have already gone past.
      this.head = this.head + 1 === CAP ? 0 : this.head + 1;
      this.n--;
    }
    let tail = this.head + this.n;
    if (tail >= CAP) tail -= CAP;
    const it = this.ring[tail]!;
    it.dir = dir;
    it.held = held;
    this.n++;
  }

  // ── Pointer ─────────────────────────────────────────────────────────────

  private onDown = (ev: PointerEvent): void => {
    ev.preventDefault();
    // Forward BEFORE the single-pointer gate, but only for the first finger:
    // the D-pad and the menus both assume one thumb, and a second pointer that
    // reached them would fight the first for the held direction.
    if (this.activeId !== -1) return;

    this.activeId = ev.pointerId;
    this.startX = this.space.toRefX(ev.clientX);
    this.startY = this.space.toRefY(ev.clientY);
    this.startT = ev.timeStamp / 1000;
    this.latched = false;
    this.forward('down', ev);

    // Capture so a thumb that leaves the element still reports its release.
    // Without it a swipe off the edge leaves activeId stuck at that pointer and
    // every later input is ignored for the rest of the run.
    try {
      this.el?.setPointerCapture(ev.pointerId);
    } catch {
      // Capture is an optimisation, not a requirement; some browsers throw for
      // a pointer that has already been released between dispatch and here.
    }
  };

  private onMove = (ev: PointerEvent): void => {
    if (ev.pointerId !== this.activeId) return;
    ev.preventDefault();
    this.forward('move', ev);
    if (this.latched) return;

    const dx = this.space.toRefX(ev.clientX) - this.startX;
    const dy = this.space.toRefY(ev.clientY) - this.startY;
    const adx = dx < 0 ? -dx : dx;
    const ady = dy < 0 ? -dy : dy;
    if (adx < SWIPE.minDist && ady < SWIPE.minDist) return;

    const dt = ev.timeStamp / 1000 - this.startT;
    const travel = adx > ady ? adx : ady;
    // A zero or negative dt comes out of coalesced and replayed timestamps.
    // Treating it as instant is right: the distance has already been travelled.
    if (dt > 0 && travel / dt < SWIPE.minSpeed) return;

    // DOMINANT AXIS ONLY, then latch. See failure (2) in the header.
    this.latched = true;
    // A flick is a one-shot request: held is false, so it decays after
    // MOVE.bufferSec instead of steering forever off a finger that has lifted.
    if (adx > ady) this.emit(dx > 0 ? DIR.RIGHT : DIR.LEFT, false);
    else this.emit(dy < 0 ? DIR.UP : DIR.DOWN, false);
  };

  private onUp = (ev: PointerEvent): void => {
    if (ev.pointerId !== this.activeId) return;
    ev.preventDefault();
    // No tap intent. A tap on the maze means nothing in a game steered by a
    // D-pad; taps belong to buttons, which read them off onPointer.
    this.forward('up', ev);
    this.release(ev.pointerId);
  };

  private onCancel = (ev: PointerEvent): void => {
    if (ev.pointerId !== this.activeId) return;
    this.forward('cancel', ev);
    this.release(ev.pointerId);
  };

  /**
   * Lost capture is a cancel. It fires benignly after our own
   * releasePointerCapture in onUp — but by then activeId is already -1, so the
   * guard below rejects it and only a genuinely stolen pointer gets through.
   */
  private onLostCapture = (ev: PointerEvent): void => {
    if (ev.pointerId !== this.activeId) return;
    this.forward('cancel', ev);
    this.release(ev.pointerId);
  };

  private forward(kind: PointerKind, ev: PointerEvent): void {
    const cb = this.onPointer;
    if (!cb) return;
    cb(
      kind,
      ev.pointerId,
      this.space.toRefX(ev.clientX),
      this.space.toRefY(ev.clientY),
      ev.timeStamp / 1000,
    );
  }

  private release(pointerId: number): void {
    this.activeId = -1;
    this.latched = false;
    const el = this.el;
    try {
      if (el && el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    } catch {
      // Already gone. Nothing to release and nothing to report.
    }
  }

  // ── Keyboard ────────────────────────────────────────────────────────────

  private static dirForKey(key: string): Dir {
    switch (key) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        return DIR.UP;
      case 'ArrowLeft':
      case 'a':
      case 'A':
        return DIR.LEFT;
      case 'ArrowDown':
      case 's':
      case 'S':
        return DIR.DOWN;
      case 'ArrowRight':
      case 'd':
      case 'D':
        return DIR.RIGHT;
      default:
        return DIR.NONE;
    }
  }

  private onKeyDown = (ev: KeyboardEvent): void => {
    const dir = Controls.dirForKey(ev.key);
    if (dir === DIR.NONE) return;
    // Only preventDefault for keys we own. Swallowing everything breaks reload,
    // devtools and tab-away, and does it silently.
    ev.preventDefault();
    // OS auto-repeat is redundant here — the state is already set and pumpHeld()
    // re-arms from it every frame — but it must not be allowed to enqueue a
    // fresh intent every 30ms and fill the ring.
    if (ev.repeat) return;
    this.keyDown[dir] = 1;
    this.heldKey = dir;
    // Enqueue as well as hold, so a keypress shorter than one frame — which a
    // fast player produces regularly at 60Hz — is still delivered.
    this.emit(dir, true);
  };

  private onKeyUp = (ev: KeyboardEvent): void => {
    const dir = Controls.dirForKey(ev.key);
    if (dir === DIR.NONE) return;
    ev.preventDefault();
    this.keyDown[dir] = 0;
    if (this.heldKey !== dir) return;
    this.heldKey = DIR.NONE;
    // Fall back to any other key still down rather than to nothing.
    for (let d = 1; d <= 4; d++) {
      if (this.keyDown[d] === 1) {
        this.heldKey = d as Dir;
        break;
      }
    }
  };

  private onBlur = (): void => {
    this.clearKeys();
  };

  private clearKeys(): void {
    this.keyDown.fill(0);
    this.heldKey = DIR.NONE;
  }
}
