/**
 * ══════════════════════════════════════════════════════════════════════════
 *  MAIN — boot, the scene graph, and the platform.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Deliberately thin. Every scene takes CALLBACKS and navigates nothing itself,
 * so the entire flow of the game is the one declaration below rather than a web
 * of scenes that each know what comes after them. Adding a screen is a change
 * here and nowhere else.
 *
 * Everything else in this file is about the DEVICE rather than the game: the
 * fixed-timestep loop, the resize debounce, the auto-pause when the tab is
 * backgrounded, the Android back button, and the ad slot's visibility. Each of
 * those is a place a phone can embarrass a canvas game, and none of them
 * belongs inside a scene.
 *
 * The whole graph, in one place:
 *
 *   splash -> levelSelect -> play -> receipt -> levelSelect
 *
 * with instructions reachable from splash and auto-opened on a first run.
 */

import type { RunSummary, SaveData } from './core/types';
import { GameLoop } from './core/loop';
import { load, recordRun, save as saveGame } from './core/storage';
import { Viewport } from './render/canvas';
import { Controls } from './input/controls';
import { Director } from './scenes/director';
import { PlayScene } from './scenes/play';
import { SplashScene } from './scenes/splash';
import { InstructionsScene } from './scenes/instructions';
import { LevelSelectScene } from './scenes/levelSelect';
import { ReceiptScene } from './scenes/receipt';
import { loadBrandAssets } from './render/mark';
import { bakedCellSize, warmCache } from './render/prerender';
import { invalidateMazeView } from './render/mazeView';
import { initAdSlot, setAdVisible } from './ui/adSlot';
import { BRAND } from './config/theme';

/** Resize storms — rotation, the Android URL bar — fire dozens of events. */
const RESIZE_DEBOUNCE_MS = 140;

// ─── Platform ───────────────────────────────────────────────────────────────

const canvas = document.getElementById('game');
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('#game canvas is missing');
}

const vp = new Viewport(canvas);
const save: SaveData = load();

initAdSlot();

const director = new Director(vp);
const controls = new Controls(vp);
controls.attach(canvas);

// ─── Query overrides ────────────────────────────────────────────────────────

/**
 * `?floor=2` boots straight onto a floor. This exists so a bug report can be
 * reproduced exactly rather than described.
 */
const params = new URLSearchParams(location.search);
const forcedLevel = Number.parseInt(params.get('level') ?? '', 10);

// ─── Scenes ─────────────────────────────────────────────────────────────────

let play: PlayScene | null = null;

const splash = new SplashScene(vp, save, {
  onStart: () => {
    // The assembly sheet opens itself exactly once, on a first run. After that
    // it is a button — a tutorial that reappears every session is a tutorial
    // players learn to dismiss without reading.
    if (!save.seenHow) {
      save.seenHow = true;
      saveGame(save);
      director.go(instructions);
      return;
    }
    director.go(levelSelect);
  },
  onHowTo: () => director.go(instructions),
});

/**
 * The level page. Unlocks follow `save.bestLevel`, so it is a record of how far
 * this player has got rather than a menu that hands out the whole game — and
 * because `recordRun` mutates the same save object the scene holds, the grid is
 * already current by the time a finished run lands back here.
 */
const levelSelect = new LevelSelectScene(vp, save, {
  onPick: (level) => startGame(false, level),
  onBack: () => director.go(splash),
});

const instructions = new InstructionsScene(vp, {
  onStart: () => director.go(levelSelect),
  onBack: () => director.go(splash),
});

const receipt = new ReceiptScene(vp, {
  onAgain: () => director.go(levelSelect),
  onHome: () => director.go(splash),
  onShop: () => {
    // A new tab, never this one: a shop tap must not destroy the run the player
    // just finished, or the receipt they are still reading.
    window.open(BRAND.href, '_blank', 'noopener');
  },
});

function finishRun(summary: RunSummary): void {
  // recordRun mutates `save` in place, and the splash holds that same object by
  // reference — so the best-score card is already current by the time the player
  // gets back to it. No setter, and no second copy to drift.
  recordRun(save, summary);
  levelSelect.setSave(save);
  director.go(receipt, summary);
}

function startGame(immediate = false, level = 1): void {
  const at = Number.isFinite(forcedLevel) ? forcedLevel : level;
  play = new PlayScene(vp, { onGameOver: finishRun }, at);
  if (immediate) director.set(play);
  else director.go(play, null);
}

controls.onIntent = (dir, held): void => {
  play?.setIntent(dir, held);
};

/**
 * The pointer stream. The swipe recogniser is cancelled ONLY for a pointer the
 * D-pad actually claimed.
 *
 * An earlier version cancelled unconditionally, which quietly disabled swiping
 * across the entire game — every scene, every pointer, forever. It looked
 * correct because the pad worked; the cost was invisible because the feature it
 * broke was the fallback nobody tests.
 */
controls.onPointer = (kind, id, x, y, t): void => {
  const claimed = play !== null && director.scene === play && play.onPointer(kind, id, x, y);
  if (claimed) {
    controls.cancelGesture();
    return;
  }
  director.onPointer(kind, id, x, y, t);
};

// ─── Loop ───────────────────────────────────────────────────────────────────

const loop = new GameLoop({
  update: (dt) => {
    controls.pumpHeld();
    director.update(dt, loop.simTime);
  },
  render: (alpha) => {
    const scene = director.scene;
    // Hidden for the WHOLE live round and visible on every menu and on the
    // pause overlay. Driven from here, once per frame, rather than from inside
    // a scene: a scene that shows and hides the banner itself is a scene that
    // gets it wrong on the one transition nobody tested. The brand stays
    // present during play through the masthead mark, the floor watermark and
    // the D-pad hub instead — those are part of the page, whereas a banner is a
    // bar sitting on top of it.
    const live = scene instanceof PlayScene && scene.live;
    setAdVisible(!live);

    vp.begin(0, 0, 0);
    director.render(vp.ctx, alpha, loop.simTime);
  },
  onQualityDrop: (level) => {
    // Dropping a rung changes the device-pixel ratio under every baked sprite.
    // A stale bake resampled at draw time is blurrier AND slower than the
    // correct one, which would defeat the point of dropping quality at all.
    vp.setRenderScale(level);
    invalidateMazeView();
    warmCache(bakedCellSize(), vp.pixelRatio);
  },
});

// ─── Lifecycle ──────────────────────────────────────────────────────────────

let resizeTimer = 0;

function applyResize(): void {
  vp.resize();
  invalidateMazeView();
  warmCache(bakedCellSize(), vp.pixelRatio);
  loop.resync();
}

function onResize(): void {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(applyResize, RESIZE_DEBOUNCE_MS);
}

window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);

/**
 * Auto-pause. A backgrounded tab stops receiving frames, so a round left
 * running is a round the player returns to having lost time from — and on
 * Android a phone call does exactly this.
 */
function autoPause(): void {
  if (play !== null && director.scene === play) play.pause();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) autoPause();
  else loop.resync();
});
window.addEventListener('blur', autoPause);

/**
 * The Android back button. A history entry is pushed at boot and re-pushed
 * after every pop, so back never leaves the game: it pauses a round instead.
 */
history.pushState({ game: true }, '');
window.addEventListener('popstate', () => {
  history.pushState({ game: true }, '');
  const scene = director.scene;
  if (scene instanceof PlayScene) scene.pause();
});

// ─── Boot ───────────────────────────────────────────────────────────────────

function hideBoot(): void {
  document.getElementById('boot')?.classList.add('hidden');
}

async function boot(): Promise<void> {
  // The brand artwork decodes before the first canvas frame, so the very first
  // thing drawn already carries the mark. Decoding never rejects — a failed
  // load falls back to vector art rather than blocking the boot path.
  await loadBrandAssets();

  if (Number.isFinite(forcedLevel)) startGame(true);
  else director.set(splash);

  loop.start();
  hideBoot();
}

void boot();
