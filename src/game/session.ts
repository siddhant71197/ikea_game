/**
 * ══════════════════════════════════════════════════════════════════════════
 *  SESSION — the run. Score, lives, level, and what the receipt will print.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents is the score living in the play scene.
 *
 * A Pac-Man's score outlives any single level — it carries across all fifteen,
 * it decides when an extra life is awarded, and it is the receipt's headline.
 * Keep it on the scene and every one of those has to be threaded back out
 * through a callback, or the scene has to survive a transition it otherwise
 * would not. Keep it here and the play scene owns exactly one thing: the level
 * currently on screen.
 *
 * The run counters are FLAT and accumulate in place. The receipt wants totals,
 * and an array of line objects would allocate on every dot eaten — a hundred
 * allocations a level for data nobody reads until the run is over.
 */

import type { RunSummary } from '../core/types';
import { PLAYER, SCORE } from '../config/tuning';

export const MAX_LEVEL = 15;

export class Session {
  score = 0;
  lives = PLAYER.lives;
  level = 1;

  dotsEaten = 0;
  medallions = 0;
  ghostsEaten = 0;
  bestCascade = 0;
  deaths = 0;
  levelsCleared = 0;
  seconds = 0;

  /**
   * Which extra-life thresholds have already paid out.
   *
   * A counter rather than a boolean per threshold, because the alternative —
   * testing `score >= threshold` every frame — awards a life on every frame
   * after the first, and the bug looks like the score being broken rather than
   * the award being broken.
   */
  private awarded = 0;

  reset(): void {
    this.score = 0;
    this.lives = PLAYER.lives;
    this.level = 1;
    this.dotsEaten = 0;
    this.medallions = 0;
    this.ghostsEaten = 0;
    this.bestCascade = 0;
    this.deaths = 0;
    this.levelsCleared = 0;
    this.seconds = 0;
    this.awarded = 0;
  }

  /** Returns true when this addition earned an extra life. */
  addScore(n: number): boolean {
    this.score += n;
    let gained = false;
    while (
      this.awarded < SCORE.extraLifeAt.length &&
      this.score >= (SCORE.extraLifeAt[this.awarded] ?? Infinity)
    ) {
      this.awarded++;
      this.lives++;
      gained = true;
    }
    return gained;
  }

  eatDot(): void {
    this.dotsEaten++;
    this.addScore(SCORE.dot);
  }

  eatMedallion(): void {
    this.medallions++;
    this.addScore(SCORE.medallion);
  }

  /** `n` is 1-based within one medallion: 1st chaser, 2nd, 3rd, 4th. */
  eatChaser(n: number): number {
    this.ghostsEaten++;
    if (n > this.bestCascade) this.bestCascade = n;
    const idx = Math.min(SCORE.cascade.length - 1, Math.max(0, n - 1));
    let points = SCORE.cascade[idx] ?? 0;
    if (n >= 4) points += SCORE.allFourBonus;
    this.addScore(points);
    return points;
  }

  /** Returns true when the run is over. */
  loseLife(): boolean {
    this.deaths++;
    this.lives--;
    return this.lives <= 0;
  }

  /** Returns true when that was the fifteenth and the store is finished. */
  clearLevel(): boolean {
    this.levelsCleared++;
    if (this.level >= MAX_LEVEL) return true;
    this.level++;
    return false;
  }

  tick(dt: number): void {
    this.seconds += dt;
  }

  summary(cleared: boolean): RunSummary {
    return {
      score: this.score,
      level: this.level,
      levelsCleared: this.levelsCleared,
      dotsEaten: this.dotsEaten,
      medallions: this.medallions,
      ghostsEaten: this.ghostsEaten,
      bestCascade: this.bestCascade,
      deaths: this.deaths,
      seconds: this.seconds,
      cleared,
    };
  }
}
