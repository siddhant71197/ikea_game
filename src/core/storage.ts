import type { RunSummary, SaveData, SavePrefs } from './types';
import { SAVE_KEY } from '../config/theme';

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  STORAGE — a save file that can never be the reason the game does not start.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents: the corrupt store that bricks the game. Every one
 * of these is real and none of them are hypothetical — Safari private mode makes
 * `localStorage.getItem` THROW rather than return null; a quota-full origin
 * throws on write; a half-written value from a tab killed mid-`setItem` parses
 * to nonsense; and an older build's save has fields this one does not expect. In
 * every case the correct behaviour is identical: shrug, hand back a complete
 * valid default, and let the player play. There is no user-visible failure mode
 * here, because a lost best score is an annoyance and a black screen is a
 * one-star review.
 *
 * So EVERY access is individually try/caught — not one try around the whole
 * function, because `matchMedia` throwing must not also cost us the parse. And
 * load() never returns a partial object: every field is read through a coercing
 * helper that supplies a default for anything missing or of the wrong type. A
 * `bestHaul` of `"420"` from a hand-edited store must not reach the receipt
 * renderer as a string.
 *
 * ─── The two whitelisted exceptions ───────────────────────────────────────
 * core/ may not touch the DOM, so tools/ can run the engine headless. This file
 * is the exception, and only for `localStorage` and `window.matchMedia` — both
 * guarded, so importing this module under bare Node degrades to defaults rather
 * than crashing at import time.
 *
 * It is also the ONE core file allowed to import config/theme, and ONLY for
 * SAVE_KEY. The key carries the brand name (a re-skin must not inherit the old
 * brand's saves), so like every brand string it lives in theme.ts. Nothing else
 * from theme may be imported here.
 */

/**
 * Bump this and every existing save is discarded rather than migrated.
 *
 * Migration code for a save file holding four numbers and three booleans is more
 * lines than it can ever be worth, and each migration is a branch that runs on
 * approximately nobody's device and is therefore never tested. Losing a best
 * score at a version change is the cheaper mistake.
 */
const VERSION = 1;

function matchMediaSafe(query: string): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

function defaultPrefs(): SavePrefs {
  return {
    haptics: true,
    // Seeded from the OS, not defaulted to false: a player who has asked their
    // phone to stop animating things has already answered this question, and
    // asking again in a settings sheet they may never open is not respecting it.
    reducedMotion: matchMediaSafe('(prefers-reduced-motion: reduce)'),
    // Right-handed is the majority; the preference exists because the D-pad on
    // the wrong side is unplayable rather than merely awkward.
    dpadRight: true,
  };
}

export function defaults(): SaveData {
  return {
    version: VERSION,
    bestHaul: 0,
    bestTealights: 0,
    bestScore: 0,
    bestLevel: 0,
    runs: 0,
    seenHow: false,
    prefs: defaultPrefs(),
  };
}

/** Non-negative integer or the fallback. Rejects NaN, Infinity, strings, null. */
function int(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const n = Math.round(v);
  return n < 0 ? fallback : n;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** Returns a COMPLETE valid SaveData on any failure whatsoever. */
export function load(): SaveData {
  const base = defaults();

  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SAVE_KEY);
  } catch {
    // Private mode, disabled storage, sandboxed iframe. Nothing to recover.
    return base;
  }
  if (!raw) return base;

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return base;
  }
  if (typeof parsed !== 'object' || parsed === null) return base;

  const d = parsed as Record<string, unknown>;
  if (int(d['version'], -1) !== VERSION) return base;

  const p = typeof d['prefs'] === 'object' && d['prefs'] !== null
    ? (d['prefs'] as Record<string, unknown>)
    : null;

  return {
    version: VERSION,
    bestHaul: int(d['bestHaul'], base.bestHaul),
    bestTealights: int(d['bestTealights'], base.bestTealights),
    bestScore: int(d['bestScore'], base.bestScore),
    bestLevel: int(d['bestLevel'], base.bestLevel),
    runs: int(d['runs'], base.runs),
    seenHow: bool(d['seenHow'], base.seenHow),
    prefs: {
      haptics: bool(p?.['haptics'], base.prefs.haptics),
      reducedMotion: bool(p?.['reducedMotion'], base.prefs.reducedMotion),
      dpadRight: bool(p?.['dpadRight'], base.prefs.dpadRight),
    },
  };
}

export function save(d: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(d));
  } catch {
    /* Persistence is a nicety. Failing to write is never worth interrupting a
       round, and there is nothing useful to tell the player about it. */
  }
}

/**
 * Fold one finished run into the save and persist it.
 *
 * Mutates in place rather than returning a new object: the caller is holding the
 * live SaveData that the settings sheet also reads, and handing back a copy
 * would leave that sheet showing the pre-run values until something reloaded it.
 *
 * `runs` counts EVERY run including a zero-haul one. It gates nothing; it exists
 * so the instructions sheet knows this is not a first-timer.
 */
export function recordRun(data: SaveData, summary: RunSummary): void {
  const score = int(summary.score, 0);
  const level = int(summary.level, 0);
  const dots = int(summary.dotsEaten, 0);
  if (score > data.bestScore) data.bestScore = score;
  if (level > data.bestLevel) data.bestLevel = level;
  if (score > data.bestHaul) data.bestHaul = score;
  if (dots > data.bestTealights) data.bestTealights = dots;
  data.runs++;
  save(data);
}
