/**
 * ══════════════════════════════════════════════════════════════════════════
 *  DIRECTOR — one scene at a time, and the wipe between them.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents: scenes that navigate themselves. Once a scene
 * knows what comes after it, the flow of the game stops being readable in any
 * one place and starts being a graph you have to reconstruct by grepping. So
 * scenes take CALLBACKS, the Director owns the swap, and main.ts declares the
 * whole graph in one block.
 *
 * The second failure it prevents is subtler and much more annoying: input
 * arriving mid-transition. Without the guard in onPointer, a tap that lands
 * during the 0.22s wipe is delivered to a scene that is on its way out — which
 * shows up as a button that "sometimes does nothing" and is almost impossible
 * to reproduce deliberately.
 */

import type { PointerKind } from '../core/types';
import type { Viewport } from '../render/canvas';
import { COLORS } from '../config/theme';
import { clamp } from '../core/math';

export type SceneId =
  | 'splash'
  | 'levelSelect'
  | 'instructions'
  | 'play'
  | 'travelator'
  | 'receipt'
  | 'closing';

export interface GameScene {
  readonly id: SceneId;
  enter(payload?: unknown): void;
  exit(): void;
  update(dt: number, simTime: number): void;
  render(ctx: CanvasRenderingContext2D, alpha: number, simTime: number): void;
  onPointer(kind: PointerKind, id: number, x: number, y: number, t: number): void;
}

/**
 * Out is slower than in. Leaving wants to feel deliberate; arriving wants to
 * get out of the way, because the player is already looking at the new screen
 * and any further ceremony is just latency.
 */
const FADE_OUT = 0.22;
const FADE_IN = 0.18;

type Phase = 'idle' | 'out' | 'in';

export class Director {
  private current: GameScene | null = null;
  private next: GameScene | null = null;
  private pendingPayload: unknown = undefined;
  private phase: Phase = 'idle';
  private fade = 0;

  constructor(private readonly vp: Viewport) {}

  get scene(): GameScene | null {
    return this.current;
  }

  get transitioning(): boolean {
    return this.phase !== 'idle';
  }

  /** Immediate swap, no wipe. Boot only. */
  set(scene: GameScene, payload?: unknown): void {
    this.current?.exit();
    this.current = scene;
    this.next = null;
    this.phase = 'idle';
    this.fade = 0;
    scene.enter(payload);
  }

  /** Fade out, swap at the midpoint, fade in. Ignored while already moving. */
  go(scene: GameScene, payload?: unknown): void {
    if (this.phase !== 'idle') return;
    this.next = scene;
    this.pendingPayload = payload;
    this.phase = 'out';
    this.fade = 0;
  }

  update(dt: number, simTime: number): void {
    if (this.phase === 'out') {
      this.fade += dt / FADE_OUT;
      if (this.fade >= 1) {
        this.fade = 1;
        this.current?.exit();
        this.current = this.next;
        this.next = null;
        this.current?.enter(this.pendingPayload);
        this.pendingPayload = undefined;
        this.phase = 'in';
      }
    } else if (this.phase === 'in') {
      this.fade -= dt / FADE_IN;
      if (this.fade <= 0) {
        this.fade = 0;
        this.phase = 'idle';
      }
    }
    this.current?.update(dt, simTime);
  }

  render(ctx: CanvasRenderingContext2D, alpha: number, simTime: number): void {
    this.current?.render(ctx, alpha, simTime);
    if (this.fade > 0) {
      // A YELLOW wipe, not a black one. A fade to black is the absence of a
      // transition; a fade to the brand's own colour is a beat, and it is the
      // cheapest moment of branding in the whole game — it happens between
      // every single screen and costs one fillRect.
      ctx.globalAlpha = clamp(this.fade, 0, 1);
      ctx.fillStyle = COLORS.wipe;
      ctx.fillRect(-this.vp.fieldW, 0, this.vp.fieldW * 3, this.vp.fieldH);
      ctx.globalAlpha = 1;
    }
  }

  onPointer(kind: PointerKind, id: number, x: number, y: number, t: number): void {
    if (this.phase !== 'idle') return;
    this.current?.onPointer(kind, id, x, y, t);
  }
}
