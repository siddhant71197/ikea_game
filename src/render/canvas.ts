/**
 * ══════════════════════════════════════════════════════════════════════════
 *  CANVAS — the ONE place that knows a device pixel exists.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURE THIS PREVENTS, in three parts.
 *
 * 1. THE SILENT CAMERA. The whole store fits on screen with no camera, which
 *    only holds if the play field's HEIGHT is the fixed axis. Map WIDTH onto
 *    REF.W instead and a 20:9 phone gets a 1280-unit-tall field crammed into
 *    fewer pixels than the 17-row grid needs, and someone "fixes" it by adding
 *    a camera. So: screen height -> REF.H always, and fieldW WIDENS past 720.
 *    Never letterbox (bars on a game whose point is reach), never scale x and y
 *    differently (a squashed IKEA ellipse is a wrong logo, not a stylisation).
 *
 * 2. THE SECOND TRANSFORM. Every draw path in this codebase works in plain
 *    reference units, and screen-shake is folded into the SAME setTransform as
 *    the ref->device scale, once per frame. The alternative — a save/translate/
 *    restore around the world draw — means two matrix pushes a frame and, worse,
 *    a standing invitation for a scene to translate again "just for this bit"
 *    and desync the D-pad hit-test from the D-pad art. No draw path knows shake
 *    exists, so no draw path can get it wrong.
 *
 * 3. THE DOUBLE-RESOLUTION BLIT. canvas.width is CSS px * dpr; anything that
 *    bakes an offscreen surface must bake at `pixelRatio`, which already folds
 *    in the adaptive render scale. Exposing dpr and pixelRatio as the same
 *    number is deliberate: there is no second, un-laddered device ratio to
 *    accidentally reach for.
 *
 * The alpha:false context is not a micro-optimisation — the app background is a
 * fully opaque blue field, so an alpha channel is pure compositing overhead on
 * Android.
 */

import { REF, RENDER } from '../config/tuning';

export class Viewport {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;

  /** Reference-units-to-CSS-pixels scale. */
  scale = 1;
  /** 1 / scale, kept as a field because toRefX/toRefY run per pointer event. */
  invScale = 1;
  /** Device pixels per CSS pixel, clamped and multiplied by the render scale. */
  dpr = 1;

  /** Play field size in reference units. Height is ALWAYS REF.H. */
  fieldW: number = REF.W;
  fieldH: number = REF.H;
  /** Horizontal offset in ref units of the nominal 720-wide column. */
  originX = 0;

  private renderScale = 1;
  private cssW = 0;
  private cssH = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', {
      alpha: false,
      desynchronized: true,
    });
    if (!ctx) throw new Error('Canvas 2D is unavailable');
    this.ctx = ctx;
    this.resize();
  }

  /**
   * Step the quality ladder. `level` indexes RENDER.scaleLadder and is clamped,
   * so a caller that keeps incrementing on slow frames cannot walk off the end.
   */
  setRenderScale(level: number): void {
    const ladder = RENDER.scaleLadder;
    const i = level < 0 ? 0 : level > ladder.length - 1 ? ladder.length - 1 : level;
    this.renderScale = ladder[i]!;
    this.resize();
  }

  resize(): void {
    const cssW = window.innerWidth;
    const cssH = window.innerHeight;
    this.cssW = cssW;
    this.cssH = cssH;

    // Height always maps to REF.H, so a cell is the same number of reference
    // units on every device and only the blue apron either side widens.
    this.scale = cssH / REF.H;
    this.fieldH = REF.H;
    this.fieldW = cssW / this.scale;
    this.originX = (this.fieldW - REF.W) / 2;
    this.invScale = 1 / this.scale;

    this.dpr = Math.min(window.devicePixelRatio || 1, RENDER.maxDpr) * this.renderScale;

    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;

    // Set once. Changing these per draw is a batch break for no benefit.
    this.ctx.textBaseline = 'middle';
    this.ctx.lineJoin = 'round';
    this.ctx.lineCap = 'round';
  }

  /**
   * Establish the ref-space transform for this frame, shake included.
   *
   * ONE setTransform. The rotation case builds the matrix by hand rather than
   * translate/rotate/translate so that it stays one call — three calls would
   * multiply three matrices per frame to reach the same place.
   */
  begin(shakeX = 0, shakeY = 0, shakeRot = 0): void {
    const s = this.scale * this.dpr;
    const ctx = this.ctx;
    if (shakeRot !== 0) {
      // Rotate about the field centre so the shake reads as a camera kick and
      // not as the world sliding off one corner.
      const cx = (this.fieldW / 2) * s;
      const cy = (this.fieldH / 2) * s;
      const cos = Math.cos(shakeRot);
      const sin = Math.sin(shakeRot);
      ctx.setTransform(
        cos * s,
        sin * s,
        -sin * s,
        cos * s,
        cx - cos * cx + sin * cy + shakeX * s,
        cy - sin * cx - cos * cy + shakeY * s,
      );
    } else {
      ctx.setTransform(s, 0, 0, s, shakeX * s, shakeY * s);
    }
  }

  /** Client (CSS) coordinates -> reference units. */
  toRefX(clientX: number): number {
    return clientX * this.invScale;
  }

  toRefY(clientY: number): number {
    return clientY * this.invScale;
  }

  /** Fraction of field width -> ref units. Layout code uses this, not REF.W. */
  fx(fraction: number): number {
    return fraction * this.fieldW;
  }

  /** Device pixels per reference unit for bakes. Identical to `dpr`, by design. */
  get pixelRatio(): number {
    return this.dpr;
  }

  get cssWidth(): number {
    return this.cssW;
  }

  get cssHeight(): number {
    return this.cssH;
  }
}
