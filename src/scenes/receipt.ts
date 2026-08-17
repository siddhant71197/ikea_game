/**
 * ══════════════════════════════════════════════════════════════════════════
 *  RECEIPT — the punchline, and the game's biggest branding surface.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE FAILURE THIS PREVENTS: a receipt that does not add up.
 *
 * The entire screen rests on one conceit — that this is a real till roll from a
 * real shop. A player reads a receipt the way they read every other receipt they
 * own: they check the column. The moment the printed prices do not sum to the
 * printed total, the object stops being a receipt and becomes a scoreboard with
 * a paper texture, and every other detail on it — the torn edge, the monospace,
 * the barcode — is spending effort defending a lie. So the ledger is summed as
 * it is built and ONE balancing row is printed when it does not reconcile. That
 * guard is the most important twelve lines in the file.
 *
 * THE SECOND FAILURE: dot leaders faked as a fixed string of periods. Measured
 * leaders — label width and value width measured, the gap between them filled at
 * draw time — are the single detail that makes a canvas rectangle read as a
 * receipt. A hardcoded '........' either wraps or leaves a hole on the one line
 * whose label is longest, which is the line the eye lands on first.
 *
 * THE THIRD: overflow. The paper is laid out at a NOMINAL width and then
 * UNIFORMLY SCALED to fit between the header margin and the button block, so a
 * good run — which prints more line items, deliberately — shrinks the roll
 * rather than running it off the bottom of a short device.
 *
 * TYPE. The joke block is SANS and the ledger is MONO, and that split is load
 * bearing: the joke is the thing to read first, so it is set in the voice the
 * rest of the game speaks in, on a yellow wash. The ledger below it is machine
 * output. Setting the joke in the mono would make it look like data; setting the
 * ledger in the sans would make it look like a UI.
 */

import type { PointerKind, RunSummary } from '../core/types';
import type { GameScene, SceneId } from './director';
import type { Viewport } from '../render/canvas';
import type { Rect } from '../render/ui';
import {
  COLORS,
  COPY,
  CURRENCY,
  PRODUCTS,
  SPACE,
  TRACKING,
  TYPE,
  font,
} from '../config/theme';
import { RECEIPT } from '../config/tuning';
import { clamp, easeOutBack, easeOutCubic, hash01 } from '../core/math';
import { drawIkeaMark, drawWordmark } from '../render/mark';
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

type Product = (typeof PRODUCTS)[number];

// ─── Layout (pure geometry, reference units) ────────────────────────────────

const TOP_MARGIN = 26;
const PAPER_MAX_W = 560;
const PAPER_MARGIN_X = 34;
const PAD_X = 30;

const ZIG_H = 13;
const ZIG_W = 22;

const BTN_MARGIN_X = SPACE.xl;
const BTN_MAX_W = 520;
const BTN_H = 88;
const BTN_GAP = 14;
const BTN_BOTTOM = SPACE.l;

/** Vertical blocks, summed for the content height and walked when drawing. */
const H_HEAD_TOP = ZIG_H + 18;
const H_MARK = 104;
const H_STORE = 30;
const H_RULE = 18;
const H_JOKE_PAD = 16;
const H_JOKE_LINE = 30;
const H_ITEMS_PAD = 10;
const H_ITEM = 28;
const H_TIME = 30;
const H_NOTE = 26;
const H_SUBTOTAL = 32;
const H_FAMILY = 32;
const H_TOTAL = 56;
const H_STAMP = 108;
const H_THANKS = 34;
const H_BARCODE = 60;
const H_WORDMARK = 54;
const H_FOOTER = 30;
const H_BOT = 18 + ZIG_H;

const F_STORE = 15;
const F_JOKE = TYPE.bodyM;
const F_ITEM = 19;
const F_TIME = 19;
const F_NOTE = 15;
const F_SUBTOTAL = 19;
const F_TOTAL_LABEL = 24;
const F_TOTAL_VALUE = 36;
const F_STAMP = 27;
const F_THANKS = 16;
const F_FOOTER = 15;

const MARK_W_FRAC = 0.4;
const STAMP_W_FRAC = 0.62;
const STAMP_H = 72;
const STAMP_TILT = -0.09;
const WORDMARK_W_FRAC = 0.3;
const BARCODE_W_FRAC = 0.6;
const BARCODE_H = 44;
const BARCODE_MAX_BARS = 72;

/** Anything under this is something a person actually walks in for. */
const CHEAP_MINOR = 1500;

/**
 * How far up the absurdity ranking the "came for" item may be drawn from.
 *
 * Price alone is not the test, and using it was the bug: KANELBULLE is 150 and
 * LINGONSYLT is 299, so both pass a price filter — and "You came for: a
 * cinnamon bun" collapses the joke, because nobody drives to an out-of-town
 * warehouse for a bun. The setup has to be a plausible single errand, which is
 * exactly what the `absurd` rank already encodes: 0-2 is a lamp, a work lamp, a
 * side table. The punchline is the LIST that follows; the first line's only job
 * is to be reasonable.
 */
const CAME_FOR_MAX_ABSURD = 2;

const ITEMS_MIN = 2;
const ITEMS_MAX = 8;

// ─── Reveal timing (seconds) ────────────────────────────────────────────────

const T_SLIDE = 0.42;
const T_ITEM_STAGGER = 0.05;
const T_ITEM_FADE = 0.18;
const T_TOTAL_GAP = 0.12;
const T_TOTAL_FADE = 0.2;
const T_STAMP_GAP = 0.24;
const T_STAMP_DUR = 0.42;
const T_FOOTER_GAP = 0.14;
const T_FOOTER_FADE = 0.22;

// ─── Dot-leader cache ───────────────────────────────────────────────────────

/**
 * Leader runs cached by length. Rebuilding the string every frame for every line
 * is a dozen string allocations a frame for no visual gain — the exact steady
 * garbage drip that shows up as a stutter and never as a spike.
 */
const dotCache: string[] = [];
const MAX_DOTS = 240;

function dotRun(n: number): string {
  if (n <= 0) return '';
  const k = n > MAX_DOTS ? MAX_DOTS : n;
  const hit = dotCache[k];
  if (hit !== undefined) return hit;
  let s = '';
  for (let i = 0; i < k; i++) s += '.';
  dotCache[k] = s;
  return s;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Minor units to a printed price. The sign leads, then the symbol. */
function money(minor: number): string {
  const neg = minor < 0;
  const abs = neg ? -minor : minor;
  const text = `${CURRENCY.symbol}${(abs / 100).toFixed(CURRENCY.decimals)}`;
  return neg ? `-${text}` : text;
}

/**
 * Snap a total so it ends .99 — prices in this shop always end .99 or .00, and
 * the total is the number a player will look hardest at. This is precisely what
 * makes the reconciliation guard live rather than decorative: the snap creates a
 * real discrepancy, and the ROUNDING row is the receipt admitting to it.
 */
function snapTotal(minor: number): number {
  // An empty basket stays empty: snapping 0 would print a one-penny total and a
  // balancing row for a receipt with nothing on it.
  if (minor <= 0) return minor;
  return Math.round(minor / 100) * 100 - 1;
}

// ─── Line model ─────────────────────────────────────────────────────────────

interface ReceiptLine {
  label: string;
  value: string;
  /** Minor units this row contributes to the printed column. */
  minor: number;
  /** False for asides, which carry no money and get no leader. */
  counts: boolean;
  dim: boolean;
}

export interface ReceiptCallbacks {
  onAgain(): void;
  onHome(): void;
  onShop(): void;
}

/** 0 = nothing held, 1 = again, 2 = shop, 3 = home. */
type Slot = 0 | 1 | 2 | 3;

export class ReceiptScene implements GameScene {
  readonly id: SceneId = 'receipt';

  private summary: RunSummary | null = null;

  /** The ledger, in mono. */
  private readonly lines: ReceiptLine[] = [];
  /** The joke block, in sans, on the yellow wash. */
  private readonly joke: string[] = [];

  private t = 0;
  private revealEnd = 0;

  private totalMinor = 0;
  private totalText = '';
  private subtotalText = '';
  private familyText = '';
  private timeText = '';
  private timeNote = '';
  private stampText = '';
  private barcodeSeed = 0;

  private readonly rAgain: Rect = makeRect(0, 0, 0, 0);
  private readonly rShop: Rect = makeRect(0, 0, 0, 0);
  private readonly rHome: Rect = makeRect(0, 0, 0, 0);
  private pressed: Slot = 0;
  private pointerId = -1;

  constructor(
    private readonly vp: Viewport,
    private readonly cb: ReceiptCallbacks,
  ) {}

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  enter(payload?: unknown): void {
    const s = (payload ?? null) as RunSummary | null;
    this.summary = s;
    this.t = 0;
    this.pressed = 0;
    this.pointerId = -1;
    this.lines.length = 0;
    this.joke.length = 0;
    if (s === null) {
      this.revealEnd = 0;
      return;
    }

    this.stampText = s.cleared ? COPY.receiptStampWin : COPY.receiptStampClose;
    this.familyText = String(s.score);
    this.barcodeSeed = s.score;
    this.buildTime(s);
    this.buildLines(s);

    const itemsEnd = T_SLIDE + this.lines.length * T_ITEM_STAGGER + T_ITEM_FADE;
    this.revealEnd =
      itemsEnd + T_TOTAL_GAP + T_TOTAL_FADE + T_STAMP_GAP + T_STAMP_DUR + T_FOOTER_GAP + T_FOOTER_FADE;
  }

  exit(): void {
    this.summary = null;
    this.lines.length = 0;
    this.joke.length = 0;
  }

  update(dt: number): void {
    if (this.t < this.revealEnd) this.t += dt;
  }

  // ── Content (built once, on enter) ────────────────────────────────────────

  /**
   * One real second is one store minute, and the footnote owns up to it. The
   * clamp is the joke's other half: nobody is in this shop for eight minutes,
   * and nobody is in it for eleven hours either — when either end bites, the
   * footnote changes to say so rather than printing a number it does not mean.
   */
  private buildTime(s: RunSummary): void {
    const raw = Math.round(s.seconds * RECEIPT.storeMinutesPerSec);
    const mins = clamp(raw, RECEIPT.storeMinutesMin, RECEIPT.storeMinutesMax);
    this.timeText = `${(mins / 60) | 0}h ${pad2(mins % 60)}m`;
    this.timeNote = mins === raw ? COPY.receiptTimeNote : COPY.receiptTimeCapped;
  }

  /**
   * HOW LONG THE RECEIPT IS, and why it is derived rather than fixed.
   *
   *   clamp(2 + floor(levelsCleared * 0.8) + floor(ghostsEaten / 4), 2, 8)
   *
   * A better run should print a longer receipt. That is the reward — the roll
   * itself gets absurd — and it costs nothing to compute. The walk through the
   * products is STRIDED from hash01(score), so the same run prints the same
   * receipt on every frame (a wobbling list would be unreadable) while two runs
   * with different scores get different shopping.
   */
  private buildLines(s: RunSummary): void {
    // Ascending by absurdity: the receipt is an escalation, so the order the
    // list is walked in is the order the joke lands in.
    const pool: Product[] = [];
    for (let i = 0; i < PRODUCTS.length; i++) {
      const p = PRODUCTS[i];
      if (p !== undefined) pool.push(p);
    }
    pool.sort((a, b) => (a.absurd !== b.absurd ? a.absurd - b.absurd : a.price - b.price));

    // The tail item is identified from the COPY rather than by hardcoding an id,
    // so the trademark stays inside theme.ts where the brand gate can see it.
    let tail: Product | null = null;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]!;
      if (COPY.receiptTealights.includes(p.thing)) tail = p;
    }

    // ── What you came for: exactly ONE cheap thing. ──
    const cheap: Product[] = [];
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]!;
      if (p !== tail && p.price < CHEAP_MINOR && p.absurd <= CAME_FOR_MAX_ABSURD) cheap.push(p);
    }
    const cameFor =
      cheap.length > 0 ? cheap[Math.floor(hash01(s.score) * cheap.length) % cheap.length]! : null;

    // ── What you left with. ──
    const want = clamp(
      2 + Math.floor(s.levelsCleared * 0.8) + Math.floor(s.ghostsEaten / 4),
      ITEMS_MIN,
      ITEMS_MAX,
    );
    const stride = 1 + Math.floor(hash01(s.score ^ 0x5bf03635) * 3);
    const start = Math.floor(hash01(s.score + 1) * pool.length);
    const picked: Product[] = [];
    for (let i = 0; i < pool.length && picked.length < want; i++) {
      const p = pool[(start + i * stride) % pool.length]!;
      if (p === tail || p === cameFor || picked.indexOf(p) >= 0) continue;
      picked.push(p);
    }
    picked.sort((a, b) => (a.absurd !== b.absurd ? a.absurd - b.absurd : a.price - b.price));

    // ── The joke block, in sans. ──
    this.joke.push(COPY.receiptCameFor);
    this.joke.push(cameFor === null ? COPY.receiptNothing : cameFor.thing);
    this.joke.push(COPY.receiptLeftWith);
    for (let i = 0; i < picked.length; i++) this.joke.push(picked[i]!.thing);
    if (tail !== null && s.dotsEaten > 0) {
      this.joke.push(`${COPY.receiptAnd} ${s.dotsEaten} ${tail.thing}`);
    } else if (picked.length === 0) {
      this.joke.push(COPY.receiptNothing);
    }

    // ── The ledger, in mono. Every row that carries money is summed as it is
    //    pushed, which is what lets the guard below be exact. ──
    let printed = 0;
    if (cameFor !== null) {
      this.lines.push(this.item(cameFor.name, cameFor.price));
      printed += cameFor.price;
    }
    for (let i = 0; i < picked.length; i++) {
      const p = picked[i]!;
      this.lines.push(this.item(p.name, p.price));
      printed += p.price;
    }

    // The tealights are free, because they are the thing you were never going
    // to leave without and the game has already made you pay for them.
    this.lines.push({
      label: `${COPY.receiptTealights} x${s.dotsEaten}`,
      value: COPY.receiptFree,
      minor: 0,
      counts: true,
      dim: false,
    });
    this.lines.push({
      label: COPY.receiptTealightAside,
      value: '',
      minor: 0,
      counts: false,
      dim: true,
    });

    // ── THE RECONCILIATION GUARD ──
    // Sum the column that was actually PRINTED and compare it to the total that
    // will actually be PRINTED. One balancing row is infinitely better than a
    // receipt a player can catch out with a calculator.
    this.totalMinor = snapTotal(printed);
    const diff = this.totalMinor - printed;
    if (diff !== 0) {
      this.lines.push({
        label: COPY.receiptRounding,
        value: money(diff),
        minor: diff,
        counts: true,
        dim: true,
      });
      printed += diff;
    }

    this.subtotalText = money(printed);
    this.totalText = money(this.totalMinor);
  }

  private item(label: string, minor: number): ReceiptLine {
    return { label, value: money(minor), minor, counts: true, dim: false };
  }

  // ── Layout ────────────────────────────────────────────────────────────────

  private contentHeight(): number {
    return (
      H_HEAD_TOP +
      H_MARK +
      H_STORE +
      H_RULE +
      H_JOKE_PAD * 2 +
      this.joke.length * H_JOKE_LINE +
      H_RULE +
      H_ITEMS_PAD +
      this.lines.length * H_ITEM +
      H_ITEMS_PAD +
      H_TIME +
      H_NOTE +
      H_RULE +
      H_SUBTOTAL +
      H_FAMILY +
      H_TOTAL +
      H_STAMP +
      H_THANKS +
      H_BARCODE +
      H_WORDMARK +
      H_FOOTER +
      H_BOT
    );
  }

  /**
   * Places the three CTAs ABOVE the ad reservation. Cheap and allocation-free,
   * so render and pointer handling can both call it and never disagree about
   * where a button is.
   */
  /**
   * Three full-width buttons, stacked.
   *
   * They were two-up on the bottom row, which broke twice at once. The
   * emphasised variant is IKEA blue and this screen's ground is IKEA blue, so
   * SHOP THE LOOK was invisible — a button painted in the background colour is
   * not a subtle button, it is a missing one. And "SHOP THE LOOK" does not fit
   * a half-width pill, so its label overhung the neighbour.
   *
   * Full width fixes the label, and the variant change (below, in render) fixes
   * the contrast. Three stacked pills also matches the splash, which is the
   * only other screen with a button block.
   */
  private layoutButtons(): void {
    const vp = this.vp;
    const w = Math.min(vp.fieldW - BTN_MARGIN_X * 2, BTN_MAX_W);
    const x = (vp.fieldW - w) / 2;
    const bottom = vp.fieldH - adReservedRef(vp) - BTN_BOTTOM;

    this.rHome.x = x;
    this.rHome.w = w;
    this.rHome.h = BTN_H;
    this.rHome.y = bottom - BTN_H;

    this.rShop.x = x;
    this.rShop.w = w;
    this.rShop.h = BTN_H;
    this.rShop.y = bottom - BTN_H * 2 - BTN_GAP;

    this.rAgain.x = x;
    this.rAgain.w = w;
    this.rAgain.h = BTN_H;
    this.rAgain.y = bottom - BTN_H * 3 - BTN_GAP * 2;
  }

  // ── Render ────────────────────────────────────────────────────────────────

  render(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    ctx.fillStyle = COLORS.appBg;
    ctx.fillRect(0, 0, vp.fieldW, vp.fieldH);

    const s = this.summary;
    if (s === null) return;

    this.layoutButtons();

    const contentH = this.contentHeight();
    const nominalW = Math.min(vp.fieldW - PAPER_MARGIN_X * 2, PAPER_MAX_W);
    const availH = this.rAgain.y - BTN_GAP * 2 - TOP_MARGIN;
    const scale = availH > 0 && contentH > availH ? availH / contentH : 1;

    ctx.save();
    ctx.translate(vp.fieldW / 2, TOP_MARGIN);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.translate(-nominalW / 2, 0);

    // The unroll: clip to the printed portion so the paper feeds out of nothing.
    const slide = easeOutCubic(clamp(this.t / T_SLIDE, 0, 1));
    if (slide < 1) {
      ctx.beginPath();
      ctx.rect(-ZIG_W, 0, nominalW + ZIG_W * 2, contentH * slide);
      ctx.clip();
    }

    this.drawPaper(ctx, nominalW, contentH);
    this.drawContent(ctx, nominalW);

    ctx.restore();

    this.drawButtons(ctx);
  }

  /** The torn edge, top and bottom. Square everywhere else, jagged here. */
  private drawPaper(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.fillStyle = COLORS.receiptPaper;
    ctx.beginPath();
    ctx.moveTo(0, ZIG_H);
    for (let x = 0; x < w; x += ZIG_W) {
      const midX = Math.min(x + ZIG_W / 2, w);
      const endX = Math.min(x + ZIG_W, w);
      ctx.lineTo(midX, 0);
      ctx.lineTo(endX, ZIG_H);
    }
    ctx.lineTo(w, h - ZIG_H);
    for (let x = w; x > 0; x -= ZIG_W) {
      const midX = Math.max(x - ZIG_W / 2, 0);
      const endX = Math.max(x - ZIG_W, 0);
      ctx.lineTo(midX, h);
      ctx.lineTo(endX, h - ZIG_H);
    }
    ctx.closePath();
    ctx.fill();
  }

  private drawContent(ctx: CanvasRenderingContext2D, w: number): void {
    const cx = w / 2;
    const innerX = PAD_X;
    const innerW = w - PAD_X * 2;
    let y = H_HEAD_TOP;

    // ── The mark, in FULL COLOUR: the only saturated thing on the paper, and
    //    the reason the whole screen reads as branded rather than as a table. ──
    drawIkeaMark(ctx, cx, y + H_MARK / 2, w * MARK_W_FRAC);
    y += H_MARK;

    drawLabel(ctx, COPY.receiptStoreLine, cx, y + H_STORE / 2, F_STORE, COLORS.receiptDim, 'center', 'receipt');
    y += H_STORE;

    this.drawRule(ctx, innerX, y + H_RULE / 2, innerW);
    y += H_RULE;

    // ── The joke, on the yellow wash, in SANS. Read this first. ──
    const jokeH = H_JOKE_PAD * 2 + this.joke.length * H_JOKE_LINE;
    fillSquare(ctx, innerX, y, innerW, jokeH, COLORS.receiptHighlight);
    for (let i = 0; i < this.joke.length; i++) {
      const text = this.joke[i]!;
      const isHeading = text === COPY.receiptCameFor || text === COPY.receiptLeftWith;
      drawLabel(
        ctx,
        text,
        innerX + SPACE.m,
        y + H_JOKE_PAD + i * H_JOKE_LINE + H_JOKE_LINE / 2,
        F_JOKE,
        COLORS.textOnYellow,
        'left',
        isHeading ? 'display' : 'body',
      );
    }
    y += jokeH;

    this.drawRule(ctx, innerX, y + H_RULE / 2, innerW);
    y += H_RULE + H_ITEMS_PAD;

    // ── The ledger, in MONO, with measured leaders. ──
    ctx.font = font('receipt', F_ITEM);
    const dotW = ctx.measureText('.').width;
    for (let i = 0; i < this.lines.length; i++) {
      const line = this.lines[i]!;
      const a = clamp((this.t - (T_SLIDE + i * T_ITEM_STAGGER)) / T_ITEM_FADE, 0, 1);
      if (a > 0) {
        ctx.globalAlpha = a;
        this.drawLeader(ctx, innerX, y + H_ITEM / 2, innerW, line, dotW);
        ctx.globalAlpha = 1;
      }
      y += H_ITEM;
    }
    y += H_ITEMS_PAD;

    const itemsEnd = T_SLIDE + this.lines.length * T_ITEM_STAGGER + T_ITEM_FADE;
    const totalAt = itemsEnd + T_TOTAL_GAP;
    ctx.globalAlpha = clamp((this.t - totalAt) / T_TOTAL_FADE, 0, 1);

    // ── Time in store. ──
    drawLabel(ctx, COPY.receiptTimeLabel, innerX, y + H_TIME / 2, F_TIME, COLORS.receiptInk, 'left', 'receipt');
    drawLabel(ctx, this.timeText, innerX + innerW, y + H_TIME / 2, F_TIME, COLORS.receiptInk, 'right', 'receipt');
    y += H_TIME;
    drawLabel(ctx, this.timeNote, innerX, y + H_NOTE / 2, F_NOTE, COLORS.receiptDim, 'left', 'receipt');
    y += H_NOTE;

    this.drawRule(ctx, innerX, y + H_RULE / 2, innerW);
    y += H_RULE;

    drawLabel(ctx, COPY.receiptSubtotal, innerX, y + H_SUBTOTAL / 2, F_SUBTOTAL, COLORS.receiptInk, 'left', 'receipt');
    drawLabel(ctx, this.subtotalText, innerX + innerW, y + H_SUBTOTAL / 2, F_SUBTOTAL, COLORS.receiptInk, 'right', 'receipt');
    y += H_SUBTOTAL;

    // Points are not money and are deliberately printed without a symbol.
    drawLabel(ctx, COPY.receiptFamily, innerX, y + H_FAMILY / 2, F_SUBTOTAL, COLORS.receiptDim, 'left', 'receipt');
    drawLabel(ctx, this.familyText, innerX + innerW, y + H_FAMILY / 2, F_SUBTOTAL, COLORS.receiptDim, 'right', 'receipt');
    y += H_FAMILY;

    drawLabel(ctx, COPY.receiptTotal, innerX, y + H_TOTAL / 2, F_TOTAL_LABEL, COLORS.receiptInk, 'left', 'receipt');
    drawLabel(ctx, this.totalText, innerX + innerW, y + H_TOTAL / 2, F_TOTAL_VALUE, COLORS.receiptInk, 'right', 'receipt');
    y += H_TOTAL;
    ctx.globalAlpha = 1;

    // ── The stamp. ──
    const stampAt = totalAt + T_TOTAL_FADE + T_STAMP_GAP;
    const stampT = clamp((this.t - stampAt) / T_STAMP_DUR, 0, 1);
    if (stampT > 0) this.drawStamp(ctx, cx, y + H_STAMP / 2, w, stampT);
    y += H_STAMP;

    // ── The foot. ──
    const footerAt = stampAt + T_STAMP_DUR + T_FOOTER_GAP;
    const footerA = clamp((this.t - footerAt) / T_FOOTER_FADE, 0, 1);
    if (footerA <= 0) return;
    ctx.globalAlpha = footerA;

    drawLabel(ctx, COPY.receiptThanks, cx, y + H_THANKS / 2, F_THANKS, COLORS.receiptInk, 'center', 'receipt');
    y += H_THANKS;

    this.drawBarcode(ctx, cx, y + (H_BARCODE - BARCODE_H) / 2, w);
    y += H_BARCODE;

    // The BLUE cut of the wordmark, because this one is printed on paper. The
    // splash uses the white cut on the blue ground; between them both shipped
    // assets stay live.
    drawWordmark(ctx, cx, y + H_WORDMARK / 2, w * WORDMARK_W_FRAC, false);
    y += H_WORDMARK;

    drawLabel(ctx, COPY.receiptFooter, cx, y + H_FOOTER / 2, F_FOOTER, COLORS.receiptDim, 'center', 'receipt');
    ctx.globalAlpha = 1;
  }

  /** `LABEL ........... £VALUE` — the gap is MEASURED and filled, never faked. */
  private drawLeader(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    line: ReceiptLine,
    dotW: number,
  ): void {
    ctx.font = font('receipt', F_ITEM);
    const ink = line.dim ? COLORS.receiptDim : COLORS.receiptInk;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.fillText(line.label, x, y);

    if (!line.counts || line.value.length === 0) return;

    const labelW = ctx.measureText(line.label).width;
    const valueW = ctx.measureText(line.value).width;

    ctx.textAlign = 'right';
    ctx.fillText(line.value, x + w, y);
    ctx.textAlign = 'left';

    if (dotW <= 0) return;
    const gapStart = x + labelW + dotW * 1.5;
    const gapEnd = x + w - valueW - dotW * 1.5;
    const count = Math.floor((gapEnd - gapStart) / dotW);
    if (count <= 0) return;
    ctx.fillStyle = COLORS.receiptDim;
    ctx.fillText(dotRun(count), gapStart, y);
  }

  /** A dashed rule reads as perforation, and costs less than a glyph run. */
  private drawRule(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
    ctx.strokeStyle = COLORS.receiptRule;
    ctx.lineWidth = 2;
    ctx.setLineDash(DASH);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
  }

  /**
   * The stamp lands with easeOutBack — it overshoots and settles, so it reads as
   * a thump rather than fading in like print. It is the one moment of physics on
   * the screen, and it is square, because a stamp is not a button.
   */
  private drawStamp(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    w: number,
    t: number,
  ): void {
    const won = this.summary?.cleared === true;
    const surface = won ? COLORS.receiptStampWin : COLORS.receiptStampClose;
    const ink = won ? COLORS.receiptStampWinText : COLORS.receiptStampCloseText;
    const pop = easeOutBack(t, 2.2);
    const sw = w * STAMP_W_FRAC;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(STAMP_TILT);
    ctx.scale(pop, pop);
    ctx.globalAlpha = clamp(t * 3, 0, 1);

    fillSquare(ctx, -sw / 2, -STAMP_H / 2, sw, STAMP_H, surface);
    strokeInset(ctx, -sw / 2 + 7, -STAMP_H / 2 + 7, sw - 14, STAMP_H - 14, ink, 2);
    drawTracked(ctx, this.stampText, 0, 0, F_STAMP, TRACKING.wide, ink, 'display', sw - SPACE.l * 2);

    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /** Bar widths hashed off the score: stable frame to frame, different per run. */
  private drawBarcode(ctx: CanvasRenderingContext2D, cx: number, top: number, w: number): void {
    const span = w * BARCODE_W_FRAC;
    const endX = cx + span / 2;
    let x = cx - span / 2;
    ctx.fillStyle = COLORS.receiptBarcode;
    for (let i = 0; i < BARCODE_MAX_BARS && x < endX; i++) {
      const bw = 1.5 + Math.floor(hash01(this.barcodeSeed + i * 7919) * 3) * 1.5;
      if (i % 2 === 0) ctx.fillRect(x, top, Math.min(bw, endX - x), BARCODE_H);
      x += bw;
    }
  }

  private drawButtons(ctx: CanvasRenderingContext2D): void {
    const a = clamp((this.t - (this.revealEnd - T_FOOTER_FADE)) / T_FOOTER_FADE, 0, 1);
    if (a <= 0) return;
    ctx.globalAlpha = a;
    drawButton(ctx, this.rAgain, COPY.receiptAgain, 'hero', this.pressed === 1);
    // `emphasis` is Skapa's real commerce action, and this is the one commerce
    // action in the game: it leaves for the actual shop.
    drawButton(ctx, this.rShop, COPY.receiptShop, 'primary', this.pressed === 2);
    drawButton(ctx, this.rHome, COPY.receiptHome, 'secondary', this.pressed === 3);
    ctx.globalAlpha = 1;
  }

  // ── Input ─────────────────────────────────────────────────────────────────

  onPointer(kind: PointerKind, id: number, x: number, y: number): void {
    if (this.summary === null) return;

    // Nobody should ever sit through the same print twice.
    if (this.t < this.revealEnd) {
      if (kind === 'down') this.t = this.revealEnd;
      return;
    }

    this.layoutButtons();

    if (kind === 'down') {
      this.pointerId = id;
      if (hitTest(this.rAgain, x, y)) this.pressed = 1;
      else if (hitTest(this.rShop, x, y)) this.pressed = 2;
      else if (hitTest(this.rHome, x, y)) this.pressed = 3;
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
      if (slot === 1 && hitTest(this.rAgain, x, y)) this.cb.onAgain();
      else if (slot === 2 && hitTest(this.rShop, x, y)) this.cb.onShop();
      else if (slot === 3 && hitTest(this.rHome, x, y)) this.cb.onHome();
    }
  }
}

/** Module-level so the dash arrays are never reallocated per rule, per frame. */
const DASH: number[] = [5, 5];
const NO_DASH: number[] = [];
