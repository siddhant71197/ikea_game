/**
 * ══════════════════════════════════════════════════════════════════════════
 *  INSTRUCTIONS — the flat-pack assembly sheet.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURE THIS PREVENTS: the wall of text.
 *
 * Four rules have to land before the first tealight, and the default shape for
 * that is a bulleted list nobody reads, on the one screen a player is trying to
 * skip. The brand already solved this problem, physically, decades ago:
 * WORDLESS NUMBERED PICTOGRAMS. A flat-pack sheet teaches six operations on one
 * page with no sentences at all, and everybody on earth can already read one.
 *
 * So this screen IS an assembly sheet — a white ground, a blue masthead, four
 * numbered square panels with hairline keylines, one drawing each. The captions
 * are tracked caps under the drawing, not instead of it, and they are short
 * enough to be a label rather than a paragraph.
 *
 * The second failure, and the reason no new art was drawn here: a tutorial that
 * shows things the game does not. Every pictogram is composed from the SAME
 * functions the play scene draws with — drawChaser, drawTrolley, drawTealight,
 * drawMedallion — so a change to an actor cannot leave this sheet teaching the
 * old artwork. A bespoke tutorial illustration is a second source of truth for
 * what the game looks like, and it is always the one that rots.
 *
 * Captions WRAP rather than squeeze: `vp.fieldW` is nearer 576 than 720 on a
 * 20:9 handset, a panel is half of that, and horizontally squeezing four words
 * into 250 units produces condensed type that reads as a different typeface.
 */

import type { PointerKind } from '../core/types';
import type { GameScene, SceneId } from './director';
import type { Viewport } from '../render/canvas';
import type { Rect } from '../render/ui';
import { DIR } from '../core/types';
import { BORDER, CHASERS, COLORS, COPY, SPACE, TRACKING, TYPE, font } from '../config/theme';
import { UI } from '../config/tuning';
import { clamp, easeOutCubic } from '../core/math';
import { drawChaser, drawChaserEyes, drawTrolley } from '../render/art/actors';
import { drawMedallion, drawTealight } from '../render/art/items';
import { drawIkeaMark } from '../render/mark';
import {
  drawButton,
  drawLabel,
  drawTracked,
  fillSquare,
  hitTest,
  makeRect,
  measureTracked,
  strokeInset,
} from '../render/ui';
import { adReservedRef } from '../ui/adSlot';

// ─── Layout (reference units) ───────────────────────────────────────────────

const MARGIN_X = SPACE.l;
const SUB_Y = UI.mastheadH + 46;
const GRID_TOP = UI.mastheadH + 88;
const PANEL_H = 292;
const PANEL_GAP = SPACE.m;
const NOTE_GAP = 52;

const BTN_MAX_W = 520;
const BTN_H = 96;
const BTN_GAP = 18;
const BTN_BOTTOM = SPACE.l;

/** The numbered chip in a panel's top-left. A price-tag chip, at label size. */
const CHIP = 40;

// ─── Reveal timing (seconds) ────────────────────────────────────────────────

const T_FADE = 0.2;
const T_SUB = 0.04;
const T_PANEL = 0.1;
const T_PANEL_STAGGER = 0.07;
const T_NOTE = T_PANEL + 4 * T_PANEL_STAGGER;
const T_BUTTONS = T_NOTE + 0.08;
const T_END = T_BUTTONS + T_FADE;

export interface InstructionsCallbacks {
  onStart(): void;
  onBack(): void;
}

/** 0 = nothing held, 1 = start, 2 = back. */
type Slot = 0 | 1 | 2;

export class InstructionsScene implements GameScene {
  readonly id: SceneId = 'instructions';

  private t = 0;
  private pressed: Slot = 0;
  private pointerId = -1;

  private readonly rStart: Rect = makeRect(0, 0, 0, 0);
  private readonly rBack: Rect = makeRect(0, 0, 0, 0);

  /** Wrapped caption lines, one array per step. Rebuilt only when width moves. */
  private readonly caption: string[][] = [[], [], [], []];
  private readonly note: string[] = [];
  private wrappedFor = -1;

  constructor(
    private readonly vp: Viewport,
    private readonly cb: InstructionsCallbacks,
  ) {}

  enter(): void {
    this.t = 0;
    this.pressed = 0;
    this.pointerId = -1;
    this.wrappedFor = -1;
  }

  exit(): void {
    this.pressed = 0;
    this.pointerId = -1;
  }

  update(dt: number): void {
    if (this.t < T_END) this.t += dt;
  }

  private panelW(): number {
    return (this.vp.fieldW - MARGIN_X * 2 - PANEL_GAP) / 2;
  }

  private layout(): void {
    const vp = this.vp;
    const w = Math.min(vp.fieldW - SPACE.xl * 2, BTN_MAX_W);
    const x = (vp.fieldW - w) / 2;
    const bottom = vp.fieldH - adReservedRef(vp) - BTN_BOTTOM;

    this.rBack.x = x;
    this.rBack.w = w;
    this.rBack.h = BTN_H;
    this.rBack.y = bottom - BTN_H;

    this.rStart.x = x;
    this.rStart.w = w;
    this.rStart.h = BTN_H;
    this.rStart.y = this.rBack.y - BTN_GAP - BTN_H;
  }

  private phase(at: number): number {
    return easeOutCubic(clamp((this.t - at) / T_FADE, 0, 1));
  }

  // ── Text wrapping ─────────────────────────────────────────────────────────

  /**
   * Greedy word wrap into a preallocated array. Measured with the SAME tracking
   * drawTracked will paint with, otherwise a caption that measured as fitting
   * overflows its panel by the accumulated letterspacing.
   */
  private wrapTracked(
    ctx: CanvasRenderingContext2D,
    text: string,
    maxW: number,
    size: number,
    tracking: number,
    out: string[],
  ): void {
    out.length = 0;
    const words = text.split(' ');
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const word = words[i]!;
      const next = line.length === 0 ? word : `${line} ${word}`;
      if (line.length > 0 && measureTracked(ctx, next, size, tracking, 'display') > maxW) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line.length > 0) out.push(line);
  }

  private wrapPlain(
    ctx: CanvasRenderingContext2D,
    text: string,
    maxW: number,
    size: number,
    out: string[],
  ): void {
    out.length = 0;
    ctx.font = font('body', size);
    const words = text.split(' ');
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const word = words[i]!;
      const next = line.length === 0 ? word : `${line} ${word}`;
      if (line.length > 0 && ctx.measureText(next).width > maxW) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line.length > 0) out.push(line);
  }

  private rewrapIfNeeded(ctx: CanvasRenderingContext2D): void {
    if (this.wrappedFor === this.vp.fieldW) return;
    this.wrappedFor = this.vp.fieldW;
    const inner = this.panelW() - SPACE.s * 2;
    for (let i = 0; i < this.caption.length; i++) {
      const step = COPY.howSteps[i];
      const out = this.caption[i];
      if (step === undefined || out === undefined) continue;
      this.wrapTracked(ctx, step.cap, inner, TYPE.labelXs, TRACKING.wide, out);
    }
    this.wrapPlain(
      ctx,
      COPY.howNote,
      this.vp.fieldW - MARGIN_X * 2,
      TYPE.bodyM,
      this.note,
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  render(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    const cx = vp.fieldW / 2;

    ctx.fillStyle = COLORS.surface;
    ctx.fillRect(0, 0, vp.fieldW, vp.fieldH);

    this.rewrapIfNeeded(ctx);
    this.layout();

    // The masthead paints at full opacity, frame one: chrome that fades in
    // reads as a screen that has not finished loading.
    this.drawMasthead(ctx);

    this.block(ctx, this.phase(T_SUB), () => {
      drawLabel(ctx, COPY.howSub, cx, SUB_Y, TYPE.bodyM, COLORS.textSecondary, 'center', 'body');
    });

    const pw = this.panelW();
    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = (i / 2) | 0;
      const x = MARGIN_X + col * (pw + PANEL_GAP);
      const y = GRID_TOP + row * (PANEL_H + PANEL_GAP);
      const p = this.phase(T_PANEL + i * T_PANEL_STAGGER);
      this.block(ctx, p, () => {
        this.drawPanel(ctx, i, x, y, pw);
      });
    }

    const noteY = GRID_TOP + PANEL_H * 2 + PANEL_GAP + NOTE_GAP;
    this.block(ctx, this.phase(T_NOTE), () => {
      for (let i = 0; i < this.note.length; i++) {
        drawLabel(
          ctx,
          this.note[i]!,
          cx,
          noteY + i * (TYPE.bodyM + 10),
          TYPE.bodyM,
          COLORS.textSecondary,
          'center',
          'body',
        );
      }
    });

    this.block(ctx, this.phase(T_BUTTONS), () => {
      drawButton(ctx, this.rStart, COPY.howCta, 'hero', this.pressed === 1);
      drawButton(ctx, this.rBack, COPY.howBack, 'secondary', this.pressed === 2);
    });
  }

  private drawMasthead(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    ctx.fillStyle = COLORS.masthead;
    ctx.fillRect(0, 0, vp.fieldW, UI.mastheadH);

    drawIkeaMark(ctx, SPACE.l + 74, UI.mastheadH / 2, 148);

    // drawTracked centres on its x, so an edge-aligned label is offset by half
    // its own measured width — passing the margin directly puts half the title
    // off the side of the screen.
    const titleW = measureTracked(ctx, COPY.howTitle, TYPE.labelS, TRACKING.wide, 'display');
    drawTracked(
      ctx,
      COPY.howTitle,
      vp.fieldW - SPACE.l - titleW / 2,
      UI.mastheadH / 2,
      TYPE.labelS,
      TRACKING.wide,
      COLORS.mastheadText,
      'display',
      vp.fieldW - SPACE.l * 2 - 170,
    );
  }

  private block(ctx: CanvasRenderingContext2D, p: number, draw: () => void): void {
    if (p <= 0) return;
    if (p >= 1) {
      draw();
      return;
    }
    ctx.save();
    ctx.globalAlpha = p;
    ctx.translate(0, (1 - p) * 12);
    draw();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** One numbered plate: chip, pictogram, caption. Square corners throughout. */
  private drawPanel(
    ctx: CanvasRenderingContext2D,
    index: number,
    x: number,
    y: number,
    w: number,
  ): void {
    const step = COPY.howSteps[index];
    if (step === undefined) return;

    fillSquare(ctx, x, y, w, PANEL_H, COLORS.surface);
    strokeInset(ctx, x, y, w, PANEL_H, COLORS.border, BORDER.hairline);

    // The number, on a yellow chip — the same object as an aisle marker on the
    // plan, which is where the player will next see a yellow chip with a
    // number on it.
    fillSquare(ctx, x, y, CHIP, CHIP, COLORS.aisleChip);
    drawTracked(
      ctx,
      step.n,
      x + CHIP / 2,
      y + CHIP / 2,
      TYPE.labelS,
      TRACKING.tight,
      COLORS.aisleChipText,
      'display',
      CHIP,
    );

    const artCx = x + w / 2;
    const artCy = y + PANEL_H * 0.40;
    const s = Math.min(w - SPACE.l * 2, PANEL_H * 0.5);
    ctx.save();
    ctx.translate(artCx, artCy);
    if (index === 0) drawStickPictogram(ctx, s);
    else if (index === 1) drawEatingPictogram(ctx, s);
    else if (index === 2) drawFourPictogram(ctx, s);
    else drawMedallionPictogram(ctx, s);
    ctx.restore();

    const lines = this.caption[index];
    if (lines === undefined) return;
    const lineH = TYPE.labelXs + 12;
    const capTop = y + PANEL_H - SPACE.m - lines.length * lineH + lineH / 2;
    for (let i = 0; i < lines.length; i++) {
      drawTracked(
        ctx,
        lines[i]!,
        x + w / 2,
        capTop + i * lineH,
        TYPE.labelXs,
        TRACKING.wide,
        COLORS.text,
        'display',
        w - SPACE.s * 2,
      );
    }
  }

  onPointer(kind: PointerKind, id: number, x: number, y: number): void {
    if (this.t < T_END && kind === 'down') this.t = T_END;

    this.layout();

    if (kind === 'down') {
      this.pointerId = id;
      if (hitTest(this.rStart, x, y)) this.pressed = 1;
      else if (hitTest(this.rBack, x, y)) this.pressed = 2;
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
      else if (slot === 2 && hitTest(this.rBack, x, y)) this.cb.onBack();
    }
  }
}

// ─── The four pictograms ────────────────────────────────────────────────────
//
// All four are drawn around a (0, 0) origin the caller has translated to, and
// all four are composed from the play scene's own art functions wherever art
// exists. Only the D-pad is drawn from primitives, because the real control is
// a live widget in render/ui.ts that takes eight runtime arguments and drawing
// a still of it here would mean inventing a fake joystick state.

/** 1 — the control, with one chevron lit. */
function drawStickPictogram(ctx: CanvasRenderingContext2D, s: number): void {
  const pad = s * 0.3;
  const gap = s * 0.04;
  const reach = pad + gap;

  // The plate, square: this is hardware, not a gamepad.
  fillSquare(ctx, -s / 2, -s / 2, s, s, COLORS.dpadPlate);

  for (let d = 1; d <= 4; d++) {
    const dx = d === 2 ? -1 : d === 4 ? 1 : 0;
    const dy = d === 1 ? -1 : d === 3 ? 1 : 0;
    const px = dx * reach - pad / 2;
    const py = dy * reach - pad / 2;
    fillSquare(ctx, px, py, pad, pad, COLORS.dpadPad);

    // The lit one is UP, and it is lit by SIZE rather than by a second colour:
    // there is no "highlight yellow" in the palette, there is only yellow.
    const k = d === DIR.UP ? 0.34 : 0.18;
    const cx = px + pad / 2;
    const cy = py + pad / 2;
    ctx.fillStyle = COLORS.dpadChevron;
    ctx.beginPath();
    ctx.moveTo(cx + dx * pad * k, cy + dy * pad * k);
    ctx.lineTo(cx - dx * pad * k + dy * pad * k, cy - dy * pad * k + dx * pad * k);
    ctx.lineTo(cx - dx * pad * k - dy * pad * k, cy - dy * pad * k - dx * pad * k);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = COLORS.dpadHub;
  ctx.beginPath();
  ctx.arc(0, 0, pad * 0.3, 0, Math.PI * 2);
  ctx.fill();
}

/** 2 — the trolley eating a row of tealights. */
function drawEatingPictogram(ctx: CanvasRenderingContext2D, s: number): void {
  const r = s * 0.2;
  const dot = s * 0.07;
  const step = s * 0.2;

  ctx.save();
  ctx.translate(-s * 0.34, 0);
  drawTrolley(ctx, r, 1);
  ctx.restore();

  // Three left ahead of it, and a gap behind where two used to be — the gap is
  // what says "eating" rather than "standing next to".
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(-s * 0.02 + i * step, 0);
    drawTealight(ctx, dot);
    ctx.restore();
  }
}

/** 3 — the four, in their own colours, all looking the same way. */
function drawFourPictogram(ctx: CanvasRenderingContext2D, s: number): void {
  const r = s * 0.14;
  const step = s * 0.3;
  for (let i = 0; i < CHASERS.length; i++) {
    const art = CHASERS[i];
    if (art === undefined) continue;
    ctx.save();
    ctx.translate((i - (CHASERS.length - 1) / 2) * step, 0);
    drawChaser(ctx, r, art.body, art.trim, art.glyph, 0);
    drawChaserEyes(ctx, r, DIR.LEFT);
    ctx.restore();
  }
}

/** 4 — the medallion, and the same four turned into blue bags. */
function drawMedallionPictogram(ctx: CanvasRenderingContext2D, s: number): void {
  const r = s * 0.13;
  const step = s * 0.3;
  for (let i = 0; i < CHASERS.length; i++) {
    const art = CHASERS[i];
    if (art === undefined) continue;
    ctx.save();
    ctx.translate((i - (CHASERS.length - 1) / 2) * step, s * 0.22);
    drawChaser(ctx, r, COLORS.chaserScared, COLORS.chaserScaredTrim, art.glyph, 0);
    ctx.restore();
  }
  ctx.save();
  ctx.translate(0, -s * 0.2);
  drawMedallion(ctx, s * 0.2);
  ctx.restore();
}
