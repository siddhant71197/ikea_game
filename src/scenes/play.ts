/**
 * ══════════════════════════════════════════════════════════════════════════
 *  PLAY — one visit to the store, all fifteen levels of it.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Classic Pac-Man: clear every tealight to finish the level, and that is the
 * whole win condition.
 *
 * ONE SCENE FOR THE WHOLE GAME, not one per level. All fifteen levels share a
 * single maze, so a scene swap between them would tear down and re-bake the
 * plan layers fifteen times for artwork that is identical every time, and would
 * flicker the ad banner on and off fourteen times a run. A level change is a
 * state transition in here, and only the dot layer is rebuilt.
 *
 * THE STATE MACHINE IS THE FILE. Everything that can go wrong in a Pac-Man goes
 * wrong in the gaps between states — a chaser that keeps chasing during the
 * death freeze, input that still steers while the level-clear animation plays,
 * a life lost twice because the collision test ran again on the next frame. So
 * every one of those is a state, `update` returns early for each, and there is
 * exactly one place each transition happens.
 */

import type { PointerKind, RunSummary } from '../core/types';
import type { GameScene, SceneId } from './director';
import type { Viewport } from '../render/canvas';
import { DIR } from '../core/types';
import { BORDER, CHASERS, COLORS, COPY, SPACE, TRACKING, TYPE } from '../config/theme';
import { HOUSE, MAZE, PLAYER, UI, cellSizeFor } from '../config/tuning';
import { MAZE_DEF } from '../config/floors';
import { C, Maze } from '../game/maze';
import { NEUTRAL_MODS } from '../game/mover';
import { Player } from '../game/player';
import { Chaser } from '../game/chaser';
import { WaveRunner } from '../game/waves';
import { forceSec, houseDots, levelParams, waveTable } from '../game/level';
import { MAX_LEVEL, Session } from '../game/session';
import { makeRng } from '../core/math';
import { DPad } from '../input/dpad';
import { bakedCellSize, getPiece, warmCache } from '../render/prerender';
import {
  buildMazeView,
  drawApron,
  drawLightsUp,
  drawPlan,
  eatDot,
  invalidateMazeView,
  refillDots,
} from '../render/mazeView';
import { drawChaserEyes } from '../render/art/actors';
import { drawIkeaMark } from '../render/mark';
import {
  drawDPad,
  drawLabel,
  drawScrim,
  drawTracked,
  fillSquare,
  measureTracked,
  strokeInset,
} from '../render/ui';

export type PlayState = 'ready' | 'playing' | 'dying' | 'cleared' | 'paused';

export interface PlayCallbacks {
  onGameOver(summary: RunSummary): void;
}

const READY_SEC = 1.6;
/** Lights up, then the card, then the next level. */
const CLEARED_SEC = 2.6;
const ANGLE: readonly number[] = [0, -Math.PI / 2, Math.PI, Math.PI / 2, 0];
/** How long a score popup stays up. */
const POP_SEC = 1.1;

export class PlayScene implements GameScene {
  readonly id: SceneId = 'play';

  state: PlayState = 'ready';
  readonly session = new Session();

  private maze: Maze;
  private player: Player;
  private readonly chasers: Chaser[] = [];
  private readonly waves = new WaveRunner(waveTable(1));
  private readonly dpad = new DPad();

  private stateTime = 0;
  private dotsLeft = 0;
  private lastFieldW = -1;
  private handRight = false;

  /** Frightened countdown; zero means nobody is edible. */
  private fright = 0;
  private cascade = 0;
  /** The SIM stream. Frightened chasers must never share with anything cosmetic. */
  private rng = makeRng(0x1ea51234);

  /** Seconds since a chaser last left the house — the deadlock breaker. */
  private sinceRelease = 0;
  /** After a death the arcade switches to one shared counter. -1 means off. */
  private globalCount = -1;

  private toast = '';
  private toastTime = 0;

  /**
   * Score popups, in four fixed slots.
   *
   * The original prints 200/400/800/1600 where the ghost was, and that readout
   * is not decoration — it is the only confirmation the player gets that the
   * power pellet did anything. Without it a medallion feels like it "sometimes"
   * works, because eating a chaser at speed looks exactly like brushing past
   * one. Four slots because four is the most that can ever be live at once.
   */
  private readonly popText = ['', '', '', ''];
  private readonly popX = [0, 0, 0, 0];
  private readonly popY = [0, 0, 0, 0];
  private readonly popT = [0, 0, 0, 0];

  /**
   * Where the run begins. Carried as a field rather than assigned to the
   * session from outside, because `enter()` resets the session — so a caller
   * that set `session.level` directly would have it silently wiped on the very
   * next frame, which is exactly what `?level=` did until it was fixed.
   */
  private startAt = 1;

  constructor(
    private readonly vp: Viewport,
    private readonly cb: PlayCallbacks,
    startAt = 1,
  ) {
    this.startAt = Math.min(MAX_LEVEL, Math.max(1, startAt));
    this.maze = this.buildMaze();
    this.player = new Player(this.maze.spawnTile);
    this.dotsLeft = this.maze.dotTotal;
    for (let i = 0; i < 4; i++) {
      this.chasers.push(new Chaser(i, MAZE_DEF.houseSeats[i] ?? this.maze.gateTile));
    }
  }

  /**
   * The cell falls out of the grid, not the other way round — and because the
   * height constraint binds on every realistic phone it is 40 units everywhere,
   * with only the blue apron changing width. That is what keeps a level-15
   * chase the same game on a 20:9 handset as on a tablet.
   */
  private buildMaze(): Maze {
    const cell = cellSizeFor(MAZE_DEF.cols, MAZE_DEF.rows, this.vp.fieldW);
    const planW = MAZE_DEF.cols * cell;
    const planH = MAZE_DEF.rows * cell;
    return Maze.compile(
      MAZE_DEF,
      cell,
      (this.vp.fieldW - planW) / 2,
      MAZE.top + (MAZE.height - planH) / 2,
    );
  }

  enter(): void {
    this.session.reset();
    this.session.level = this.startAt;
    this.startLevel();
    this.relayout();
  }

  exit(): void {
    invalidateMazeView();
  }

  /** Level start and post-death: everything except the dots. */
  private placeActors(): void {
    this.player.respawn(this.maze.spawnTile);
    this.player.invuln = PLAYER.respawnInvulnSec;
    for (let i = 0; i < this.chasers.length; i++) this.chasers[i]!.reset(this.maze, i);
    this.waves.reset(waveTable(this.session.level));
    this.fright = 0;
    this.cascade = 0;
    this.sinceRelease = 0;
    this.dpad.reset();
    this.state = 'ready';
    this.stateTime = 0;
  }

  private startLevel(): void {
    this.maze = this.buildMaze();
    this.dotsLeft = this.maze.dotTotal;
    // The global counter is a post-death mode only: a death arms it, a new
    // level disarms it.
    this.globalCount = -1;
    this.placeActors();
  }

  private relayout(): void {
    const eaten = this.maze.dotTotal - this.dotsLeft;
    this.maze = this.buildMaze();
    // A resize rebuilds the maze, which would otherwise refill every dot the
    // player has already eaten — turning a rotation into a free reset.
    if (eaten > 0) this.reapplyEaten(eaten);
    this.lastFieldW = this.vp.fieldW;
    this.dpad.layout(this.vp.fieldW, this.handRight);
    warmCache(this.maze.cell, this.vp.pixelRatio);
    invalidateMazeView();
    buildMazeView(this.maze, MAZE_DEF, this.vp.pixelRatio);
  }

  /**
   * Only the dot COUNT survives a rebuild, not which tiles were eaten.
   *
   * Keeping a per-tile eaten set would be the honest fix and costs an
   * allocation per level for a case that only fires on rotation. Clearing
   * outward from the player approximates it closely enough that nobody notices,
   * and the count stays exact — which is what the level-clear test reads.
   */
  private reapplyEaten(count: number): void {
    const n = this.maze.cols * this.maze.rows;
    let removed = 0;
    const start = this.player.mover.tile;
    for (let r = 0; r < n && removed < count; r++) {
      const t = (start + r) % n;
      if (this.maze.contentAt(t) === C.DOT) {
        this.maze.takeContent(t);
        removed++;
      }
    }
  }

  setHand(right: boolean): void {
    this.handRight = right;
    this.dpad.layout(this.vp.fieldW, right);
  }

  pause(): void {
    if (this.state === 'playing') this.state = 'paused';
  }

  resume(): void {
    if (this.state === 'paused') this.state = 'playing';
  }

  setIntent(dir: number, held: boolean): void {
    if (this.state !== 'playing') return;
    this.player.setIntent(dir as 0 | 1 | 2 | 3 | 4, held);
  }

  // ─── Update ───────────────────────────────────────────────────────────────

  update(dt: number): void {
    if (this.vp.fieldW !== this.lastFieldW) this.relayout();
    this.stateTime += dt;
    if (this.toastTime > 0) this.toastTime -= dt;

    if (this.state === 'ready') {
      if (this.stateTime >= READY_SEC) {
        this.state = 'playing';
        this.stateTime = 0;
      }
      return;
    }

    if (this.state === 'dying') {
      if (this.stateTime >= PLAYER.deathFreezeSec) {
        if (this.session.lives <= 0) {
          this.cb.onGameOver(this.session.summary(false));
          return;
        }
        // After a death the house switches to the shared counter, so a player
        // who dies early is not left facing an empty house for half a level.
        this.globalCount = 0;
        this.placeActors();
      }
      return;
    }

    if (this.state === 'cleared') {
      if (this.stateTime >= CLEARED_SEC) {
        const finished = this.session.clearLevel();
        if (finished) {
          this.cb.onGameOver(this.session.summary(true));
          return;
        }
        this.startLevel();
        refillDots(this.maze, this.vp.pixelRatio);
      }
      return;
    }

    if (this.state === 'paused') return;

    // ── playing ──
    this.session.tick(dt);
    if (this.player.invuln > 0) this.player.invuln -= dt;
    for (let i = 0; i < 4; i++) if (this.popT[i]! > 0) this.popT[i]! -= dt;
    if (this.dpad.heldDir !== DIR.NONE) this.player.setIntent(this.dpad.heldDir, true);

    if (this.fright > 0) {
      this.fright -= dt;
      if (this.fright <= 0) {
        this.fright = 0;
        this.cascade = 0;
        for (const c of this.chasers) c.endFright(this.waves.mode);
      }
    }

    // The wave clock pauses while anyone is frightened, as the arcade does.
    if (this.waves.update(dt, this.fright > 0)) {
      for (const c of this.chasers) c.reverse(this.maze);
    }

    this.player.update(this.maze, NEUTRAL_MODS, dt, (tile) => this.onTileEntered(tile));

    const ctx = {
      playerTile: this.player.mover.tile,
      playerDir: this.player.mover.dir,
      blinkyTile: this.chasers[0]!.mover.tile,
      mode: this.waves.mode,
      level: this.session.level,
      dotsRemaining: this.dotsLeft,
      dotTotal: this.maze.dotTotal,
      frightRng: this.rng,
    };
    for (const c of this.chasers) c.update(this.maze, ctx, dt);

    this.releaseFromHouse(dt);
    this.checkContact();

    // Elroy: the runaway trolley speeds up as the store empties.
    const params = levelParams(this.session.level);
    const runaway = this.chasers[0]!;
    runaway.elroy = this.dotsLeft <= params.elroy2 ? 2 : this.dotsLeft <= params.elroy1 ? 1 : 0;

    if (this.dotsLeft <= 0) {
      this.state = 'cleared';
      this.stateTime = 0;
    }
  }

  private onTileEntered(tile: number): void {
    const what = this.maze.contentAt(tile);
    if (what === C.DOT) {
      this.maze.takeContent(tile);
      eatDot(this.maze, tile);
      this.dotsLeft--;
      this.session.eatDot();
      this.countDot();
    } else if (what === C.MEDALLION) {
      this.maze.takeContent(tile);
      this.session.eatMedallion();
      this.countDot();
      this.beginFright();
    }
  }

  /**
   * The house dot counter, as the arcade does it.
   *
   * Only the FIRST penned chaser counts, which is what makes the release order
   * fixed and therefore learnable. A shared counter would release them in
   * whatever order the array happened to be in.
   */
  private countDot(): void {
    if (this.globalCount >= 0) {
      this.globalCount++;
      return;
    }
    for (const c of this.chasers) {
      if (c.state === 'house') {
        c.dotCounter++;
        return;
      }
    }
  }

  private releaseFromHouse(dt: number): void {
    this.sinceRelease += dt;
    const personal = houseDots(this.session.level);
    for (let i = 1; i < this.chasers.length; i++) {
      const c = this.chasers[i]!;
      if (c.state !== 'house') continue;
      const need = this.globalCount >= 0 ? (HOUSE.globalDots[i - 1] ?? 0) : (personal[i - 1] ?? 0);
      const have = this.globalCount >= 0 ? this.globalCount : c.dotCounter;
      // The force timer is the deadlock breaker: stand still eating nothing and
      // they come out anyway, so a stalled player cannot farm an empty maze.
      if (have >= need || this.sinceRelease >= forceSec(this.session.level)) {
        c.leaveHouse(this.maze);
        this.sinceRelease = 0;
        return;
      }
    }
  }

  private beginFright(): void {
    this.fright = levelParams(this.session.level).frightSec;
    this.cascade = 0;
    for (const c of this.chasers) c.setFrightened(this.maze);
    this.setToast(COPY.toastFrakta);
  }

  private checkContact(): void {
    if (this.player.invuln > 0 || this.player.mover.transit > 0) return;
    const reach = this.maze.cell * PLAYER.contactFrac;
    const px = this.actorX(this.player.mover);
    const py = this.actorY(this.player.mover);
    for (const c of this.chasers) {
      if (c.state === 'eaten' || c.state === 'house') continue;
      const dx = this.actorX(c.mover) - px;
      const dy = this.actorY(c.mover) - py;
      if (dx * dx + dy * dy > reach * reach) continue;

      if (c.state === 'frightened') {
        this.cascade++;
        const points = this.session.eatChaser(this.cascade);
        this.popScore(points, this.actorX(c.mover), this.actorY(c.mover));
        c.eat();
        continue;
      }
      this.die();
      return;
    }
  }

  private die(): void {
    const over = this.session.loseLife();
    this.state = 'dying';
    this.stateTime = 0;
    this.dpad.reset();
    this.setToast(over ? COPY.lastLifeLine : COPY.toastLifeLost);
  }

  private popScore(points: number, x: number, y: number): void {
    const slot = this.cascade > 0 ? (this.cascade - 1) % 4 : 0;
    this.popText[slot] = String(points);
    this.popX[slot] = x;
    this.popY[slot] = y;
    this.popT[slot] = POP_SEC;
  }

  private setToast(text: string): void {
    this.toast = text;
    this.toastTime = 2.2;
  }

  private actorX(m: { tile: number; ox: number }): number {
    const col = m.tile % this.maze.cols;
    return this.maze.originX + col * this.maze.cell + this.maze.cell / 2 + m.ox;
  }

  private actorY(m: { tile: number; oy: number }): number {
    const row = (m.tile / this.maze.cols) | 0;
    return this.maze.originY + row * this.maze.cell + this.maze.cell / 2 + m.oy;
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  render(ctx: CanvasRenderingContext2D, _alpha: number, simTime: number): void {
    const vp = this.vp;
    ctx.fillStyle = COLORS.surfaceQuiet;
    ctx.fillRect(0, 0, vp.fieldW, vp.fieldH);

    this.drawMasthead(ctx);
    this.drawHud(ctx);
    drawApron(ctx, vp.fieldW, MAZE.top, MAZE.height);
    drawPlan(ctx);
    this.drawMedallions(ctx, simTime);
    if (this.state !== 'cleared') this.drawChasers(ctx, simTime);
    this.drawPlayer(ctx);
    if (this.state === 'cleared') this.drawCleared(ctx);

    this.drawPops(ctx);
    drawDPad(ctx, this.dpad.rects, this.dpad.pressedDir);
    if (this.toastTime > 0) this.drawToast(ctx);
    if (this.state === 'ready') this.drawReady(ctx);
    if (this.state === 'paused') this.drawPause(ctx);
  }

  private drawMasthead(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    ctx.fillStyle = COLORS.masthead;
    ctx.fillRect(0, 0, vp.fieldW, UI.mastheadH);
    drawIkeaMark(ctx, SPACE.l + 74, UI.mastheadH / 2, 148);

    const text = `${COPY.hudLevel} ${this.session.level}`;
    const w = measureTracked(ctx, text, TYPE.labelS, TRACKING.wide, 'display');
    drawTracked(
      ctx,
      text,
      vp.fieldW - SPACE.l - w / 2,
      UI.mastheadH / 2,
      TYPE.labelS,
      TRACKING.wide,
      COLORS.mastheadText,
      'display',
    );
  }

  private drawHud(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    const top = UI.mastheadH;
    fillSquare(ctx, 0, top, vp.fieldW, UI.hudH, COLORS.hudCard);

    // drawTracked centres on its x, so an edge-aligned label is offset by half
    // its own measured width. Passing the margin directly puts half of it off
    // the side of the screen.
    const sW = measureTracked(ctx, COPY.hudScore, TYPE.labelXs, TRACKING.wider, 'display');
    drawTracked(ctx, COPY.hudScore, SPACE.l + sW / 2, top + 26, TYPE.labelXs, TRACKING.wider, COLORS.textTertiary, 'display');
    drawLabel(ctx, String(this.session.score), SPACE.l, top + 60, TYPE.headingM, COLORS.text, 'left', 'display');

    const dW = measureTracked(ctx, COPY.hudDots, TYPE.labelXs, TRACKING.wider, 'display');
    drawTracked(ctx, COPY.hudDots, vp.fieldW - SPACE.l - dW / 2, top + 26, TYPE.labelXs, TRACKING.wider, COLORS.textTertiary, 'display');
    drawLabel(ctx, String(this.dotsLeft), vp.fieldW - SPACE.l, top + 60, TYPE.headingM, COLORS.text, 'right', 'display');

    ctx.fillStyle = COLORS.border;
    ctx.fillRect(SPACE.l, top + 84, vp.fieldW - SPACE.l * 2, BORDER.hairline);

    const pip = 20;
    const shown = Math.max(this.session.lives, 3);
    for (let i = 0; i < shown; i++) {
      const lit = i < this.session.lives;
      fillSquare(
        ctx,
        SPACE.l + i * (pip + SPACE.xs),
        top + 96,
        pip,
        pip,
        lit ? COLORS.lifeFull : COLORS.lifeSpent,
      );
    }
  }

  private drawMedallions(ctx: CanvasRenderingContext2D, simTime: number): void {
    const sprite = getPiece('medallion');
    if (!sprite) return;
    const size = bakedCellSize();
    const pulse = 1 + Math.sin(simTime * 3.2) * 0.08;
    for (let t = 0; t < this.maze.content.length; t++) {
      if (this.maze.content[t] !== C.MEDALLION) continue;
      const col = t % this.maze.cols;
      const row = (t / this.maze.cols) | 0;
      const x = this.maze.originX + col * this.maze.cell + this.maze.cell / 2;
      const y = this.maze.originY + row * this.maze.cell + this.maze.cell / 2;
      const s = size * pulse;
      ctx.drawImage(sprite, x - s / 2, y - s / 2, s, s);
    }
  }

  private drawChasers(ctx: CanvasRenderingContext2D, simTime: number): void {
    const size = bakedCellSize();
    const hem = Math.floor(simTime * 6) % 2;
    for (const c of this.chasers) {
      const x = this.actorX(c.mover);
      const y = this.actorY(c.mover);

      if (c.state === 'eaten') {
        // Eyes only. The missing chassis is the tell that this one is on its way
        // home and can be ignored.
        ctx.save();
        ctx.translate(x, y);
        drawChaserEyes(ctx, size * 0.34, c.mover.dir);
        ctx.restore();
        continue;
      }

      let id = `chaser:${CHASERS[c.index]?.id ?? 'runaway'}:${hem}`;
      let frightened = false;
      if (c.state === 'frightened') {
        frightened = true;
        // The flash is a CLOCK, not a decoration: it alternates against the
        // remaining time, so the player can read how long they have left
        // without looking away from the maze.
        const warn = this.fright < 2 && Math.floor(this.fright * 8) % 2 === 0;
        id = `fright:${warn ? 1 : 0}`;
      }
      const sprite = getPiece(id);
      if (!sprite) continue;
      ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
      if (!frightened) {
        ctx.save();
        ctx.translate(x, y);
        drawChaserEyes(ctx, size * 0.34, c.mover.dir);
        ctx.restore();
      }
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D): void {
    const m = this.player.mover;
    const phase = Math.min(3, Math.max(0, Math.floor(this.player.chompPhase * 4) % 4));
    const sprite = getPiece(`trolley:${phase}`);
    if (!sprite) return;
    const size = bakedCellSize();
    ctx.save();
    ctx.translate(this.actorX(m), this.actorY(m));
    if (this.state === 'dying') {
      // It does not die, it tips over. Nobody gets hurt in an IKEA.
      ctx.rotate((this.stateTime / PLAYER.deathFreezeSec) * Math.PI * 0.5);
    } else {
      ctx.rotate(ANGLE[m.dir] ?? 0);
    }
    ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
    ctx.restore();
  }

  private drawCleared(ctx: CanvasRenderingContext2D): void {
    // The store lights go up. Pac-Man flashes the maze; this is what that looks
    // like in a shop at the end of trading, and it is one rect over a baked
    // layer rather than a second bake.
    const t = this.stateTime;
    if (t < 1.4) {
      drawLightsUp(ctx, Math.floor(t * 5) % 2 === 0 ? 1 : 0);
      return;
    }

    const vp = this.vp;
    const w = Math.min(460, vp.fieldW - SPACE.xl * 2);
    const h = 132;
    const x = (vp.fieldW - w) / 2;
    const y = MAZE.top + MAZE.height / 2 - h / 2;
    fillSquare(ctx, x, y, w, h, COLORS.surface);
    strokeInset(ctx, x, y, w, h, COLORS.border, BORDER.hairline * 2);
    drawTracked(ctx, COPY.floorDoneTitle, vp.fieldW / 2, y + h * 0.38, TYPE.headingL, TRACKING.wide, COLORS.text, 'display');
    drawLabel(ctx, COPY.floorDoneSub, vp.fieldW / 2, y + h * 0.72, TYPE.bodyM, COLORS.textSecondary, 'center', 'body');
  }

  private drawReady(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    const w = Math.min(460, vp.fieldW - SPACE.xl * 2);
    const h = 132;
    const x = (vp.fieldW - w) / 2;
    const y = MAZE.top + MAZE.height / 2 - h / 2;
    fillSquare(ctx, x, y, w, h, COLORS.surface);
    strokeInset(ctx, x, y, w, h, COLORS.border, BORDER.hairline * 2);
    drawTracked(ctx, `${COPY.hudLevel} ${this.session.level}`, vp.fieldW / 2, y + h * 0.38, TYPE.headingL, TRACKING.wide, COLORS.text, 'display');
    drawLabel(ctx, COPY.splashSub, vp.fieldW / 2, y + h * 0.72, TYPE.bodyM, COLORS.textSecondary, 'center', 'body');
  }

  private drawPops(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < 4; i++) {
      const t = this.popT[i]!;
      if (t <= 0) continue;
      // Rises as it fades, so two popups in the same corridor never sit on top
      // of each other long enough to be unreadable.
      const k = 1 - t / POP_SEC;
      drawLabel(
        ctx,
        this.popText[i]!,
        this.popX[i]!,
        this.popY[i]! - k * 34,
        TYPE.headingS,
        COLORS.btnHero,
        'center',
        'display',
      );
    }
  }

  private drawToast(ctx: CanvasRenderingContext2D): void {
    // Inside the apron, never over the plan — a toast that covers a corridor is
    // a toast that gets you caught.
    const y = MAZE.top + MAZE.height - 26;
    drawLabel(ctx, this.toast, this.vp.fieldW / 2, y, TYPE.labelS, COLORS.textInverse, 'center', 'body');
  }

  private drawPause(ctx: CanvasRenderingContext2D): void {
    const vp = this.vp;
    drawScrim(ctx, vp.fieldW, vp.fieldH, 0.72);
    drawTracked(ctx, COPY.pauseTitle, vp.fieldW / 2, vp.fieldH * 0.44, TYPE.headingXl, TRACKING.wide, COLORS.textInverse, 'display');
    drawLabel(ctx, COPY.pauseResume, vp.fieldW / 2, vp.fieldH * 0.54, TYPE.bodyM, COLORS.btnHero, 'center', 'body');
  }

  /** True when the D-pad claimed the pointer — see the note in main.ts. */
  onPointer(kind: PointerKind, id: number, x: number, y: number): boolean {
    if (this.state === 'paused') {
      if (kind === 'down') this.resume();
      return false;
    }
    return this.dpad.handle(kind, id, x, y);
  }

  get live(): boolean {
    return this.state !== 'paused';
  }
}
