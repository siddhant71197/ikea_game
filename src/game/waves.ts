/**
 * ══════════════════════════════════════════════════════════════════════════
 *  WAVES — scatter and chase, and the timer that STOPS for a medallion.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents: the wave clock that keeps running while the
 * chasers are frightened.
 *
 * It is the obvious implementation — one accumulator, one table — and it is
 * wrong in a way no test catches and no player can report. Level 1 scatters for
 * 7 seconds after an 18 second chase. Eat a medallion at the wrong moment and
 * the whole 8-second fright window falls inside that 7-second scatter: the
 * chasers spend it blue and fleeing, the scatter expires unnoticed, and the
 * instant the medallion wears off they are back in CHASE from four directions.
 * The player experiences it as "the game cheated me", because the breather they
 * were driving toward never arrived, and there is no frame on which anything
 * looks broken.
 *
 * The arcade pauses the mode timer for exactly this reason. So: `update` is
 * given `frightened` and returns early. The scatter the player is counting on
 * is still there when the blue wears off, in full.
 *
 * The return value is the FLIP EDGE, not the mode. Force-reversing every chaser
 * is the caller's job and it must happen exactly once per flip — if this
 * returned the mode instead, the caller would have to remember the previous one
 * to spot the change, which is the same state stored twice.
 */

export type Mode = 'scatter' | 'chase';

export class WaveRunner {
  /** Entry 0 is scatter, and every even entry after it. */
  mode: Mode = 'scatter';

  private table: readonly number[];
  /** Which entry of `table` is running. Past the end means endless. */
  private phase = 0;
  private timer = 0;

  constructor(table: readonly number[]) {
    this.table = table;
    this.reset(table);
  }

  /**
   * Returns TRUE on the frame the mode flips, so the caller can force-reverse.
   * At most one flip per call: a dt long enough to cross two whole phases is a
   * dt the loop should not have delivered, and swallowing phases silently would
   * hide that.
   */
  update(dt: number, frightened: boolean): boolean {
    // THE PAUSE. See the header — this line is the whole point of the file.
    if (frightened) return false;

    const span = this.table[this.phase] ?? -1;
    // -1, or running off the end of the table: the final chase never expires.
    if (span < 0) return false;

    this.timer += dt;
    if (this.timer < span) return false;

    this.timer -= span;
    this.phase++;
    this.mode = this.phase % 2 === 0 ? 'scatter' : 'chase';
    return true;
  }

  /** Back to the first scatter. Called on a new level and after a life lost. */
  reset(table: readonly number[]): void {
    this.table = table;
    this.phase = 0;
    this.timer = 0;
    this.mode = 'scatter';
  }
}
