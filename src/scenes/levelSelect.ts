/**
 * ══════════════════════════════════════════════════════════════════════════
 *  LEVEL SELECT — fifteen visits to one store, on one screen.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURE THIS PREVENTS: a grid sized from the WIDTH alone.
 *
 * Three columns of square tiles is a width problem for about ten seconds, and
 * then it is a height problem forever. Divide `fieldW` by three, make the tile
 * square, stack five rows — at fieldW 720 that is a 212-unit tile and 1132 units
 * of grid, which does not fit under a 88-unit masthead in a 1280-unit field, and
 * the bottom row lands somewhere behind the ad banner. Nothing throws. The
 * screen simply ships with levels 13, 14 and 15 unreachable, on the phone that
 * is not the reviewer's.
 *
 * So the tile is the SMALLER of the width-derived and the height-derived size,
 * and the height it is derived from is the real one: masthead, title block, and
 * the back button laid out UPWARD from `adReservedRef(vp)` — which is measured
 * from the live DOM element and so already carries a notched phone's safe-area
 * inset. The grid gets what is left and is centred in it. On every device all
 * fifteen tiles are on screen and square, and on a 20:9 handset (fieldW ≈ 576,
 * never 720) the tiles get smaller rather than the last row getting lost.
 *
 * THE SECOND FAILURE: a locked tile that presses. Greying a tile and leaving it
 * tappable is the version everyone ships first — it looks right and it is a lie,
 * because the press animation promises something the release does not do.
 * `levelAt()` returns 0 for anything above the unlock, so a locked tile is not
 * pressable, not just not-firing.
 *
 * THE THIRD: fifteen tiles that all look the same. The player's actual question
 * is "where do I carry on", and the answer is the ONE yellow tile — the highest
 * unlocked level — which is the only saturated thing on the screen. That is one
 * hero per screen, which is the yellow button budget exactly.
 *
 * Difficulty is not a decoration here: the second line on every tile is banded
 * from `levelParams(n).ghost`, the real chaser speed out of the tuning table, so
 * the hint cannot drift away from the game the way fifteen hand-written strings
 * would the first time a row is retuned.
 */

import type { PointerKind, SaveData } from '../core/types';
import type { GameScene, SceneId } from './director';
import type { Viewport } from '../render/canvas';
import type { Rect } from '../render/ui';
import { BORDER, COLORS, COPY, SPACE, TRACKING, TYPE } from '../config/theme';
import { LEVELS, UI } from '../config/tuning';
import { clamp, easeOutCubic } from '../core/math';
import { levelParams } from '../game/level';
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

// ─── The grid ───────────────────────────────────────────────────────────────

const COUNT = LEVELS.length;
const COLS = 3;
const ROWS = Math.ceil(COUNT / COLS);

// ─── Layout (reference units) ───────────────────────────────────────────────

const MARGIN_X = SPACE.l;
const GAP = SPACE.m;
/** A tile past this stops reading as a tile and starts reading as a card. */
const TILE_MAX = 200;

const MARK_W = 148;
/** Masthead back affordance: chevron, then the label. */
const CHEV = 16;
const CHEV_GAP = SPACE.s;

const TITLE_DY = 56;
const SUB_DY = 104;
/** Masthead bottom to the top of the band the grid is centred in. */
const HEAD_H = 140;

const BTN_MAX_W = 520;
const BTN_H = 96;
const BTN_BOTTOM = SPACE.l;
/** Clear air between the last row and the back button. */
const GRID_BOTTOM_GAP = SPACE.l;

/** Number, then the difficulty band, either side of the tile centre. */
const NUM_DY = -0.10;
const BAND_DY = 0.26;

// ─── Difficulty bands ───────────────────────────────────────────────────────

/**
 * THE BAND RULE, and it is one line of arithmetic over the real table:
 * `levelParams(n).ghost` is chaser speed in tiles/sec and runs 4.6 → 6.1 across
 * the fifteen rows. Two cuts, at 5.2 and 5.7, split that into 1-4 / 5-9 / 10-15
 * — which is where the curve actually steps, not where three equal buckets would
 * put it. Retune a row and its tile re-bands itself; nothing here to update.
 */
const GHOST_BUSY = 5.2;
const GHOST_CLOSING = 5.7;

function bandFor(level: number): number {
  const g = levelParams(level).ghost;
  if (g >= GHOST_CLOSING) return 2;
  if (g >= GHOST_BUSY) return 1;
  return 0;
}

// ─── Reveal timing (seconds) ────────────────────────────────────────────────

const T_FADE = 0.2;
const T_TITLE = 0.04;
const T_SUB = 0.1;
const T_GRID = 0.16;
const T_ROW_STAGGER = 0.05;
const T_BACK = T_GRID + ROWS * T_ROW_STAGGER + 0.04;
const T_END = T_BACK + T_FADE;

/** How far a staggered block travels on its way in. Small on purpose. */
const RISE = 14;

/** Difficulty bands, easiest first. Derived from the real ghost-speed column. */
const LEVEL_BANDS: readonly string[] = [COPY.bandEasy, COPY.bandMid, COPY.bandHard];

export interface LevelSelectCallbacks {
  onPick(level: number): void;
  onBack(): void;
}

/** 0 = nothing held, 1..COUNT = a tile, then the two backs. */
const SLOT_NONE = 0;
const SLOT_BACK = COUNT + 1;
const SLOT_MASTHEAD = COUNT + 2;

export class LevelSelectScene implements GameScene {
  readonly id: SceneId = 'levelSelect';

  private save: SaveData;
  private t = 0;
  private pressed = SLOT_NONE;
  private pointerId = -1;

  /** Highest playable level. Recomputed only when the save changes. */
  private unlocked = 1;

  private readonly tiles: Rect[] = [];
  private readonly rBack: Rect = makeRect(0, 0, 0, 0);
  private readonly rMastBack: Rect = makeRect(0, 0, 0, 0);

  /** `1`..`15` and the band index per level, both built once. */
  private readonly numbers: string[] = [];
  private readonly bands: number[] = [];

  constructor(
    private readonly vp: Viewport,
    save: SaveData,
    private readonly cb: LevelSelectCallbacks,
  ) {
    this.save = save;
    for (let n = 1; n <= COUNT; n++) {
      this.tiles.push(makeRect(0, 0, 0, 0));
      this.numbers.push(String(n));
      this.bands.push(bandFor(n));
    }
    this.refreshUnlocked();
  }

  // ─── Scene contract ───────────────────────────────────────────────────────

  enter(): void {
    this.t = 0;
    this.pressed = SLOT_NONE;
    this.pointerId = -1;
    this.refreshUnlocked();
  }

  exit(): void {
    this.pressed = SLOT_NONE;
    this.pointerId = -1;
  }

  /** Called after a run, which is where bestLevel moves. */
  setSave(save: SaveData): void {
    this.save = save;
    this.refreshUnlocked();
  }

  update(dt: number): void {
    if (this.t < T_END) this.t += dt;
  }

  private refreshUnlocked(): void {
    // A fresh save has bestLevel 0 and level 1 is plainly playable, so the floor
    // is 1 — not `bestLevel`, which would render a screen with nothing on it.
    this.unlocked = clamp(Math.max(1, Math.floor(this.save.bestLevel)), 1, COUNT);
  }

  // ─── Geometry ─────────────────────────────────────────────────────────────

  /**
   * Cheap enough that render and pointer handling both call it, which is what
   * stops the art and the touch target from ever disagreeing about where a tile
   * is. Writes into preallocated rects: no allocation, per frame or per tap.
   */
  private layout(): void {
    const vp = this.vp;

    const btnW = Math.min(vp.fieldW - SPACE.xl * 2, BTN_MAX_W);
    const btnBottom = vp.fieldH - adReservedRef(vp) - BTN_BOTTOM;
    this.rBack.x = (vp.fieldW - btnW) / 2;
    this.rBack.w = btnW;
    this.rBack.h = BTN_H;
    this.rBack.y = btnBottom - BTN_H;

    this.rMastBack.w = CHEV + CHEV_GAP + MEASURE_BACK + SPACE.l * 2;
    this.rMastBack.h = UI.mastheadH;
    this.rMastBack.x = vp.fieldW - this.rMastBack.w;
    this.rMastBack.y = 0;

    // The band the grid lives in, and the tile that fits it in BOTH axes.
    const top = UI.mastheadH + HEAD_H;
    const bottom = this.rBack.y - GRID_BOTTOM_GAP;
    const byWidth = (vp.fieldW - MARGIN_X * 2 - GAP * (COLS - 1)) / COLS;
    const byHeight = (bottom - top - GAP * (ROWS - 1)) / ROWS;
    const size = Math.max(0, Math.min(byWidth, byHeight, TILE_MAX));

    const gridW = size * COLS + GAP * (COLS - 1);
    const gridH = size * ROWS + GAP * (ROWS - 1);
    const x0 = (vp.fieldW - gridW) / 2;
    const y0 = top + Math.max(0, (bottom - top - gridH) / 2);

    for (let i = 0; i < COUNT; i++) {
      const r = this.tiles[i];
      if (r === undefined) continue;
      r.x = x0 + (i % COLS) * (size + GAP);
      r.y = y0 + Math.floor(i / COLS) * (size + GAP);
      r.w = size;
      r.h = size;
    }
  }

  /** Eased 0..1 for one staggered block. */
  private phase(at: number): number {
    return easeOutCubic(clamp((this.t - at) / T_FADE, 0, 1));
  }

  // ─── Painting ─────────────────────────────────────────────────────────────

  render(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    const cx = vp.fieldW / 2;

    // The big blue box, and the frame clear in one fill.
    ctx.fillStyle = COLORS.appBg;
    ctx.fillRect(0, 0, vp.fieldW, vp.fieldH);

    this.measureBackOnce(ctx);
    this.layout();

    // The masthead paints at full opacity, frame one: chrome that fades in
    // reads as a screen that has not finished loading.
    this.drawMasthead(ctx);

    const colW = vp.fieldW - MARGIN_X * 2;

    const pTitle = this.phase(T_TITLE);
    if (this.begin(ctx, pTitle)) {
      drawTracked(
        ctx,
        COPY.levelsTitle,
        cx,
        UI.mastheadH + TITLE_DY,
        TYPE.headingM,
        TRACKING.wide,
        COLORS.textInverse,
        'display',
        colW,
      );
      this.end(ctx, pTitle);
    }

    const pSub = this.phase(T_SUB);
    if (this.begin(ctx, pSub)) {
      drawLabel(
        ctx,
        COPY.levelsSub,
        cx,
        UI.mastheadH + SUB_DY,
        TYPE.bodyM,
        COLORS.textInverse,
        'center',
        'body',
      );
      this.end(ctx, pSub);
    }

    for (let row = 0; row < ROWS; row++) {
      const p = this.phase(T_GRID + row * T_ROW_STAGGER);
      if (!this.begin(ctx, p)) continue;
      const first = row * COLS;
      const last = Math.min(first + COLS, COUNT);
      for (let i = first; i < last; i++) this.drawTile(ctx, i);
      this.end(ctx, p);
    }

    const pBack = this.phase(T_BACK);
    if (this.begin(ctx, pBack)) {
      drawButton(ctx, this.rBack, COPY.levelsBack, 'secondary', this.pressed === SLOT_BACK);
      this.end(ctx, pBack);
    }
  }

  /**
   * One tile. SQUARE corners and a flat fill: the corner language here is pills
   * or squares, a tile is not a button, and elevation is the background step and
   * the keyline rather than a shadow — which is banned twice over, once for the
   * brand and once because shadowBlur is the worst Canvas2D cliff there is.
   */
  private drawTile(ctx: CanvasRenderingContext2D, index: number): void {
    const r = this.tiles[index];
    if (r === undefined || r.w <= 0) return;

    const level = index + 1;
    const locked = level > this.unlocked;
    const next = level === this.unlocked;
    const held = this.pressed === level;

    // Shrink on press by the same 2 units drawButton uses, so a tile and a
    // button confirm a touch identically.
    const inset = held ? 2 : 0;
    const x = r.x + inset;
    const y = r.y + inset;
    const w = r.w - inset * 2;
    const h = r.h - inset * 2;

    let fill: string;
    let ink: string;
    let sub: string;
    if (locked) {
      fill = COLORS.btnDisabled;
      ink = COLORS.btnDisabledText;
      sub = COLORS.btnDisabledText;
    } else if (next) {
      // The one hero on the screen: where to carry on, answered before anything
      // is read. #111111 on #FFDB00 is 14.6:1; blue-on-yellow is banned.
      fill = COLORS.btnHero;
      ink = COLORS.btnHeroText;
      sub = COLORS.btnHeroText;
    } else {
      fill = COLORS.surface;
      ink = COLORS.text;
      sub = COLORS.textTertiary;
    }

    fillSquare(ctx, x, y, w, h, fill);
    if (!locked && !next) strokeInset(ctx, x, y, w, h, COLORS.border, BORDER.hairline);

    drawTracked(
      ctx,
      this.numbers[index] ?? '',
      x + w / 2,
      y + h / 2 + h * NUM_DY,
      Math.min(TYPE.displayM, h * 0.34),
      TRACKING.tight,
      ink,
      'display',
      w - SPACE.m * 2,
    );

    drawTracked(
      ctx,
      LEVEL_BANDS[this.bands[index] ?? 0] ?? '',
      x + w / 2,
      y + h / 2 + h * BAND_DY,
      TYPE.labelXs,
      TRACKING.wide,
      sub,
      'display',
      w - SPACE.s * 2,
    );
  }

  private drawMasthead(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    const midY = UI.mastheadH / 2;

    ctx.fillStyle = COLORS.masthead;
    ctx.fillRect(0, 0, vp.fieldW, UI.mastheadH);
    fillSquare(ctx, 0, UI.mastheadH - BORDER.hairline, vp.fieldW, BORDER.hairline, COLORS.mastheadRule);

    drawIkeaMark(ctx, SPACE.l + MARK_W / 2, midY, MARK_W);

    // The back affordance: a chevron and a word, pressed or not. Two stroked
    // lines rather than a filled triangle, so the glyph keeps the optical weight
    // of the type beside it.
    const held = this.pressed === SLOT_MASTHEAD;
    const tint = held ? COLORS.btnHero : COLORS.mastheadText;
    const labelW = MEASURE_BACK;
    const labelCx = vp.fieldW - SPACE.l - labelW / 2;
    const chevCx = labelCx - labelW / 2 - CHEV_GAP - CHEV / 2;

    ctx.strokeStyle = tint;
    ctx.lineWidth = BORDER.hover;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(chevCx + CHEV / 2, midY - CHEV / 2);
    ctx.lineTo(chevCx - CHEV / 2, midY);
    ctx.lineTo(chevCx + CHEV / 2, midY + CHEV / 2);
    ctx.stroke();

    drawTracked(
      ctx,
      COPY.levelsBack,
      labelCx,
      midY,
      TYPE.labelS,
      TRACKING.wide,
      tint,
      'display',
      vp.fieldW - SPACE.l * 2 - MARK_W,
    );
  }

  /**
   * The back label's advance width, measured ONCE. measureTracked walks the
   * string glyph by glyph and mutates ctx.font; doing that every frame for a
   * four-letter constant is pure cost, and doing it in layout() — which the
   * pointer path also calls — would need a context it does not have.
   */
  private measureBackOnce(ctx: CanvasRenderingContext2D): void {
    if (MEASURE_BACK > 0) return;
    MEASURE_BACK = measureTracked(ctx, COPY.levelsBack, TYPE.labelS, TRACKING.wide, 'display');
  }

  /**
   * Open a staggered block: fade plus a small rise. Split into begin/end rather
   * than taking a draw callback, because a callback allocates one closure per
   * block per frame — the steady garbage drip that shows up as a stutter and
   * never as a spike.
   */
  private begin(ctx: CanvasRenderingContext2D, p: number): boolean {
    if (p <= 0) return false;
    if (p < 1) {
      ctx.save();
      ctx.globalAlpha = p;
      ctx.translate(0, (1 - p) * RISE);
    }
    return true;
  }

  private end(ctx: CanvasRenderingContext2D, p: number): void {
    if (p < 1) {
      ctx.restore();
      // Restored to 1 rather than to whatever it was: the Director owns the only
      // other writer of globalAlpha and it is always 1 when a scene renders.
      ctx.globalAlpha = 1;
    }
  }

  // ─── Input ────────────────────────────────────────────────────────────────

  /** 1-based level under a point, or 0 for none — LOCKED INCLUDED. */
  private levelAt(x: number, y: number): number {
    for (let i = 0; i < COUNT; i++) {
      const r = this.tiles[i];
      if (r !== undefined && hitTest(r, x, y)) {
        return i + 1 > this.unlocked ? SLOT_NONE : i + 1;
      }
    }
    return SLOT_NONE;
  }

  onPointer(kind: PointerKind, id: number, x: number, y: number): void {
    // Nobody should sit through the same entrance twice.
    if (this.t < T_END) {
      if (kind === 'down') this.t = T_END;
      // Fall through: the tap still lands on whatever it hit.
    }

    this.layout();

    if (kind === 'down') {
      this.pointerId = id;
      if (hitTest(this.rBack, x, y)) this.pressed = SLOT_BACK;
      else if (hitTest(this.rMastBack, x, y)) this.pressed = SLOT_MASTHEAD;
      else this.pressed = this.levelAt(x, y);
      return;
    }

    if (kind === 'cancel') {
      this.pressed = SLOT_NONE;
      this.pointerId = -1;
      return;
    }

    if (kind === 'up' && id === this.pointerId) {
      const slot = this.pressed;
      this.pressed = SLOT_NONE;
      this.pointerId = -1;
      if (slot === SLOT_NONE) return;
      if (slot === SLOT_BACK) {
        if (hitTest(this.rBack, x, y)) this.cb.onBack();
        return;
      }
      if (slot === SLOT_MASTHEAD) {
        if (hitTest(this.rMastBack, x, y)) this.cb.onBack();
        return;
      }
      // A tile fires only on release INSIDE the same tile it was pressed in.
      const r = this.tiles[slot - 1];
      if (r !== undefined && hitTest(r, x, y)) this.cb.onPick(slot);
    }
  }
}

/**
 * Module-level because it is a property of the type, not of a scene instance —
 * the label, its size and its tracking are all constants, so the measurement is
 * too. 0 means "not measured yet"; the first render fills it in.
 */
let MEASURE_BACK = 0;
