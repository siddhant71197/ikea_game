/**
 * ══════════════════════════════════════════════════════════════════════════
 *  SPLASH — the blue front door, and the first thing anyone sees.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURE THIS PREVENTS: chrome that fades in.
 *
 * A staggered entrance is the cheapest bit of polish on a title screen, and the
 * obvious way to build it is to fade EVERYTHING up from zero together — mark
 * included. That single decision makes the first 200ms of the game read as a
 * page that has not finished loading, on the one screen where the player is
 * deciding whether this is a real product. So the mark and the blue ground paint
 * at FULL OPACITY from frame one and only the copy, the card and the buttons
 * stagger in behind them. The brand is never the thing that is still arriving.
 *
 * The second failure: a CTA under the ad banner. The button block is laid out
 * UPWARD from `adReservedRef(vp)`, which is measured from the live DOM element
 * and therefore already includes a notched phone's safe-area inset. Laying the
 * buttons out downward from the title — the natural reading order — puts the
 * primary action behind the banner on exactly the short devices nobody has.
 *
 * Everything is measured against `vp.fieldW`, never against the nominal 720:
 * on a 20:9 handset the field is nearer 576 and a column centred on 360 is off
 * to one side of the screen.
 */

import type { PointerKind, SaveData } from '../core/types';
import type { GameScene, SceneId } from './director';
import type { Viewport } from '../render/canvas';
import type { Rect } from '../render/ui';
import { BORDER, COLORS, COPY, SPACE, TRACKING, TYPE } from '../config/theme';
import { clamp, easeOutCubic } from '../core/math';
import { drawIkeaMark, drawWordmark, markHeight } from '../render/mark';
import {
  drawButton,
  drawLabel,
  drawTracked,
  fillSquare,
  hitTest,
  makeRect,
  strokeInset,
} from '../render/ui';
import { adReservedRef } from '../ui/adSlot';

// ─── Layout (reference units) ───────────────────────────────────────────────

const MARK_W = 220;
const MARK_CY = 214;

const CARD_MAX_W = 520;
const CARD_H = 168;
const CARD_TOP = 512;

const BTN_MAX_W = 520;
const BTN_H = 96;
const BTN_GAP = 18;
const COL_MARGIN_X = SPACE.xl;

const WORDMARK_W = 156;

// ─── Reveal timing (seconds) ────────────────────────────────────────────────

const T_FADE = 0.22;
const T_EYEBROW = 0.04;
const T_TITLE = 0.1;
const T_SUB = 0.18;
const T_CARD = 0.26;
const T_BUTTONS = 0.34;
const T_FOOTER = 0.42;
const T_END = T_FOOTER + T_FADE;

/** How far a staggered block travels on its way in. Small on purpose. */
const RISE = 14;

export interface SplashCallbacks {
  onStart(): void;
  onHowTo(): void;
}

/** 0 = nothing held, 1 = start, 2 = how-to. */
type Slot = 0 | 1 | 2;

export class SplashScene implements GameScene {
  readonly id: SceneId = 'splash';

  private t = 0;
  private pressed: Slot = 0;
  private pointerId = -1;

  private readonly rStart: Rect = makeRect(0, 0, 0, 0);
  private readonly rHowTo: Rect = makeRect(0, 0, 0, 0);

  constructor(
    private readonly vp: Viewport,
    private readonly save: SaveData,
    private readonly cb: SplashCallbacks,
  ) {}

  enter(): void {
    this.t = 0;
    this.pressed = 0;
    this.pointerId = -1;
  }

  exit(): void {
    this.pressed = 0;
    this.pointerId = -1;
  }

  update(dt: number): void {
    if (this.t < T_END) this.t += dt;
  }

  /**
   * Placed UPWARD from the ad reservation, and cheap enough that render and
   * pointer handling can both call it — which is what stops the art and the
   * touch target from ever disagreeing about where a button is.
   */
  private layout(): void {
    const vp = this.vp;
    const w = Math.min(vp.fieldW - COL_MARGIN_X * 2, BTN_MAX_W);
    const x = (vp.fieldW - w) / 2;
    const bottom = vp.fieldH - adReservedRef(vp);
    const footerY = bottom - SPACE.l - TYPE.labelXs;
    const howTop = footerY - 52 - markHeight(WORDMARK_W) - BTN_H;

    this.rStart.x = x;
    this.rStart.w = w;
    this.rStart.h = BTN_H;
    this.rStart.y = howTop - BTN_GAP - BTN_H;

    this.rHowTo.x = x;
    this.rHowTo.w = w;
    this.rHowTo.h = BTN_H;
    this.rHowTo.y = howTop;
  }

  /** Eased 0..1 for one staggered block. */
  private phase(at: number): number {
    return easeOutCubic(clamp((this.t - at) / T_FADE, 0, 1));
  }

  render(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    const cx = vp.fieldW / 2;

    // The big blue box, literally.
    ctx.fillStyle = COLORS.appBg;
    ctx.fillRect(0, 0, vp.fieldW, vp.fieldH);

    this.layout();

    // THE MARK, AT FULL OPACITY, FRAME ONE. See the header.
    drawIkeaMark(ctx, cx, MARK_CY, MARK_W);

    const colW = Math.min(vp.fieldW - COL_MARGIN_X * 2, BTN_MAX_W);

    this.block(ctx, this.phase(T_EYEBROW), () => {
      drawTracked(
        ctx,
        COPY.splashEyebrow,
        cx,
        MARK_CY + markHeight(MARK_W) / 2 + 58,
        TYPE.labelXs,
        TRACKING.signage,
        COLORS.textInverse,
        'display',
        colW,
      );
    });

    this.block(ctx, this.phase(T_TITLE), () => {
      drawTracked(
        ctx,
        COPY.splashTitle,
        cx,
        392,
        TYPE.displayM,
        TRACKING.wide,
        COLORS.textInverse,
        'display',
        colW,
      );
    });

    this.block(ctx, this.phase(T_SUB), () => {
      drawLabel(ctx, COPY.splashSub, cx, 448, TYPE.bodyM, COLORS.textInverse, 'center', 'body');
    });

    this.block(ctx, this.phase(T_CARD), () => {
      this.drawBestCard(ctx, cx, colW);
    });

    this.block(ctx, this.phase(T_BUTTONS), () => {
      drawButton(ctx, this.rStart, COPY.splashCta, 'hero', this.pressed === 1);
      drawButton(ctx, this.rHowTo, COPY.splashHowTo, 'secondary', this.pressed === 2);
    });

    this.block(ctx, this.phase(T_FOOTER), () => {
      const bottom = vp.fieldH - adReservedRef(vp);
      const footerY = bottom - SPACE.l - TYPE.labelXs;
      // The WHITE cut, because this one sits on the blue ground. The receipt
      // uses the blue cut on paper; between them both shipped assets are live.
      drawWordmark(ctx, cx, footerY - 46, WORDMARK_W, true);
      drawTracked(
        ctx,
        COPY.splashFooter,
        cx,
        footerY,
        TYPE.labelXs,
        TRACKING.wider,
        COLORS.textInverse,
        'display',
        colW,
      );
    });
  }

  /**
   * One staggered block: fade plus a small rise. globalAlpha is restored to 1
   * rather than to whatever it was, because the Director owns the only other
   * writer of it and it is always 1 by the time a scene renders.
   */
  private block(ctx: CanvasRenderingContext2D, p: number, draw: () => void): void {
    if (p <= 0) return;
    if (p >= 1) {
      draw();
      return;
    }
    ctx.save();
    ctx.globalAlpha = p;
    ctx.translate(0, (1 - p) * RISE);
    draw();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /**
   * The best-haul card. A WHITE plate with SQUARE corners on the blue ground —
   * elevation here is the background step and the keyline, never a shadow.
   */
  private drawBestCard(ctx: CanvasRenderingContext2D, cx: number, colW: number): void {
    const w = Math.min(colW, CARD_MAX_W);
    const x = cx - w / 2;
    const y = CARD_TOP;

    fillSquare(ctx, x, y, w, CARD_H, COLORS.surface);
    strokeInset(ctx, x, y, w, CARD_H, COLORS.border, BORDER.hairline);

    drawTracked(
      ctx,
      COPY.splashBest,
      cx,
      y + 38,
      TYPE.labelXs,
      TRACKING.wider,
      COLORS.textTertiary,
      'display',
      w - SPACE.l * 2,
    );

    if (this.save.bestScore <= 0) {
      drawLabel(
        ctx,
        COPY.splashBestEmpty,
        cx,
        y + CARD_H * 0.64,
        TYPE.bodyM,
        COLORS.textPlaceholder,
        'center',
        'body',
      );
      return;
    }

    drawLabel(
      ctx,
      String(this.save.bestScore),
      cx,
      y + 92,
      TYPE.headingXl,
      COLORS.text,
      'center',
      'display',
    );
    drawTracked(
      ctx,
      `${COPY.hudLevel} ${this.save.bestLevel}`,
      cx,
      y + 138,
      TYPE.labelXs,
      TRACKING.wide,
      COLORS.textSecondary,
      'display',
      w - SPACE.l * 2,
    );
  }

  onPointer(kind: PointerKind, id: number, x: number, y: number): void {
    // Nobody should ever sit through the same entrance twice.
    if (this.t < T_END) {
      if (kind === 'down') this.t = T_END;
      // Fall through: the tap still lands on whatever it hit.
    }

    this.layout();

    if (kind === 'down') {
      this.pointerId = id;
      if (hitTest(this.rStart, x, y)) this.pressed = 1;
      else if (hitTest(this.rHowTo, x, y)) this.pressed = 2;
      else this.pressed = 0;
      return;
    }

    if (kind === 'cancel') {
      this.pressed = 0;
      this.pointerId = -1;
      return;
    }

    if (kind === 'up' && id === this.pointerId) {
      const slot = this.pressed;
      this.pressed = 0;
      this.pointerId = -1;
      if (slot === 1 && hitTest(this.rStart, x, y)) this.cb.onStart();
      else if (slot === 2 && hitTest(this.rHowTo, x, y)) this.cb.onHowTo();
    }
  }
}
