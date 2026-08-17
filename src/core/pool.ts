/**
 * ══════════════════════════════════════════════════════════════════════════
 *  POOL — fixed capacity, decided once, never renegotiated.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents: the growing pool. A pool that doubles when it fills
 * looks harmless in review and then allocates 180 particle structs during the
 * one frame a prize is collected — which is the exact frame that already has the
 * most work in it. The stutter lands on the most memorable moment in the round.
 *
 * So `acquire()` returns -1 when the pool is full and the caller drops the
 * effect. A particle that visibly does not spawn is better than a frame that
 * visibly does not render, and at the cap sizes in JUICE.particles the player
 * cannot tell the difference anyway — 180 specks and 188 specks are the same
 * puff of confetti.
 *
 * Two rules make this worth having, and breaking either silently undoes it:
 *   1. The factory must assign EVERY field the struct will ever have. V8 then
 *      keeps one hidden class for the type forever.
 *   2. Nothing may add, delete or retype a field afterwards. Reset by
 *      OVERWRITING values, never by rebuilding the object.
 *
 * INDICES, NOT REFERENCES. acquire() hands back an index because an index cannot
 * be retained past its release: `pool.get(i)` re-reads the slot, so a stale
 * index yields a recycled struct that a `live(i)` check rejects, where a stale
 * object reference would silently be mutated by two owners at once.
 */
export class Pool<T> {
  /** The backing store. Indexed by the values acquire() returns. */
  readonly items: readonly T[];

  /** Free-index stack. `free[0 .. freeTop-1]` are the available slots. */
  private readonly free: Int32Array;
  private freeTop: number;

  /** 1 when the slot is out on loan. Guards double-release, which would push the
   *  same index twice and hand it to two owners on the next two acquires. */
  private readonly used: Uint8Array;

  constructor(capacity: number, factory: (index: number) => T) {
    const n = capacity > 0 ? capacity | 0 : 0;
    const items = new Array<T>(n);
    this.free = new Int32Array(n);
    this.used = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      items[i] = factory(i);
      // Reverse fill so the first acquires walk forward through memory, which is
      // the order the update loop reads them in.
      this.free[i] = n - 1 - i;
    }
    this.items = items;
    this.freeTop = n;
  }

  get capacity(): number {
    return this.items.length;
  }

  get liveCount(): number {
    return this.items.length - this.freeTop;
  }

  /** Slot index, or -1 when exhausted. See the header: -1 means DROP IT. */
  acquire(): number {
    if (this.freeTop === 0) return -1;
    const idx = this.free[--this.freeTop]!;
    this.used[idx] = 1;
    return idx;
  }

  /** The struct at `index`. Only meaningful while `live(index)` is true. */
  get(index: number): T {
    return this.items[index]!;
  }

  live(index: number): boolean {
    return index >= 0 && index < this.used.length && this.used[index] === 1;
  }

  /** Idempotent: releasing a slot that is already free is a no-op, not a bug. */
  release(index: number): void {
    if (index < 0 || index >= this.used.length) return;
    if (this.used[index] === 0) return;
    this.used[index] = 0;
    this.free[this.freeTop++] = index;
  }

  /** Between floors and on death. Cheaper and safer than releasing one by one. */
  releaseAll(): void {
    const n = this.items.length;
    for (let i = 0; i < n; i++) {
      this.used[i] = 0;
      this.free[i] = n - 1 - i;
    }
    this.freeTop = n;
  }
}
