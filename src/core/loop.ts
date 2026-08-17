import { LOOP, RENDER } from '../config/tuning';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  LOOP — a fixed step, and a frame budget that gives ground before it breaks.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents (1): the variable-dt simulation. Speeds here are in
 * TILES PER SECOND and cornering is decided by a sub-cell tolerance band; at a
 * variable dt a 90Hz phone samples that band twice as often as a 60Hz one and
 * takes corners the 60Hz phone misses. The maze would be a different maze per
 * device. So the sim only ever advances by LOOP.stepSec, and the renderer is
 * handed the leftover fraction to interpolate with.
 *
 * The failure this prevents (2): the death spiral. A backgrounded tab returns
 * with a 30-second gap; an unclamped accumulator asks for 1800 steps, the frame
 * takes four seconds, which produces a bigger gap, which asks for more steps.
 * The round is over and the device is hot. Two guards: rawDt is clamped to
 * LOOP.maxFrameDt BEFORE it is accumulated, and if the step budget is exhausted
 * with time still owed, that time is DISCARDED rather than carried.
 *
 * The failure this prevents (3): the honest-but-unplayable render. When frames
 * are consistently over budget the answer is a softer image, not a slower game,
 * so a sustained slow streak steps DOWN through RENDER.scaleLadder. It never
 * steps back up: an image that oscillates between two sharpnesses is far more
 * noticeable than one that is slightly soft for the rest of the round.
 *
 * ─── The one exception to the core/ DOM ban ───────────────────────────────
 * core/ may not touch `document`, `window`, `navigator`, `Math.random` or
 * `performance`, so that tools/ can import the real engine and run it headless
 * under bare Node. THIS FILE is the single whitelisted exception, and only for
 * `requestAnimationFrame` / `cancelAnimationFrame`. Note what is NOT here:
 * `performance.now()`. The timestamp comes in as the rAF callback argument, so
 * the clock is a parameter rather than a global, and a headless driver replaces
 * this class entirely rather than having to stub a browser clock.
 */

export interface LoopCallbacks {
  /** Called with a fixed dt. May be called 0..LOOP.maxStepsPerFrame times per frame. */
  update(dt: number): void;
  /** alpha is the fractional position between the last two sim steps, 0..1. */
  render(alpha: number): void;
  /** Fired once per drop, with the new index into RENDER.scaleLadder. */
  onQualityDrop?(level: number): void;
}

export class GameLoop {
  private rafId = 0;
  /** -1 means "re-baseline on the next frame" — see resync(). */
  private last = -1;
  private acc = 0;
  private running = false;

  /** Seconds of SIMULATED time. The authoritative clock: the closing-time
   *  countdown, wave table and den releases all read this, never wall time. */
  simTime = 0;

  private frameMs = 16.7;
  private slowStreak = 0;
  private qualityLevel = 0;

  // Debug readouts.
  fps = 60;
  lastStepCount = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;

  constructor(private readonly cb: LoopCallbacks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = -1;
    this.acc = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  /**
   * Call after any gap the loop must NOT try to catch up on: returning from a
   * backgrounded tab, resuming from pause, finishing a floor interstitial.
   * Without it the accumulator spends its whole step budget replaying time
   * nobody saw, and the player is caught by a chaser that moved while the phone
   * was in a pocket.
   */
  resync(): void {
    this.last = -1;
    this.acc = 0;
  }

  /** Current index into RENDER.scaleLadder. Only ever increases. */
  get quality(): number {
    return this.qualityLevel;
  }

  /** The resolution multiplier the renderer should currently be drawing at. */
  get renderScale(): number {
    return RENDER.scaleLadder[this.qualityLevel] ?? 1;
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    // First frame after start()/resync(): establish the baseline and render one
    // frame at alpha 0. Stepping the sim here would use a garbage dt.
    if (this.last < 0) {
      this.last = now;
      this.lastStepCount = 0;
      this.cb.render(0);
      return;
    }

    const rawDt = (now - this.last) / 1000;
    this.last = now;

    this.trackFrame(rawDt);

    const dt = rawDt > LOOP.maxFrameDt ? LOOP.maxFrameDt : rawDt < 0 ? 0 : rawDt;
    this.acc += dt;

    let steps = 0;
    while (this.acc >= LOOP.stepSec && steps < LOOP.maxStepsPerFrame) {
      this.cb.update(LOOP.stepSec);
      this.simTime += LOOP.stepSec;
      this.acc -= LOOP.stepSec;
      steps++;
    }
    // Budget exhausted with time still owed: drop it rather than fall further
    // behind every frame. Guard (2) in the header.
    if (steps === LOOP.maxStepsPerFrame && this.acc > LOOP.stepSec) this.acc = 0;
    this.lastStepCount = steps;

    this.cb.render(this.acc / LOOP.stepSec);
  };

  private trackFrame(rawDt: number): void {
    const ms = rawDt * 1000;
    // Exponential average: one multiply-add, no ring buffer, and it ignores the
    // single 200ms frame that every GC produces rather than reacting to it.
    this.frameMs += (ms - this.frameMs) * 0.1;

    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // DOWN ONLY. See guard (3) in the header.
    if (this.frameMs > RENDER.slowFrameMs) {
      this.slowStreak++;
      if (this.slowStreak >= RENDER.slowFrameStreak) {
        this.slowStreak = 0;
        if (this.qualityLevel < RENDER.scaleLadder.length - 1) {
          this.qualityLevel++;
          this.cb.onQualityDrop?.(this.qualityLevel);
        }
      }
    } else {
      this.slowStreak = 0;
    }
  }
}
