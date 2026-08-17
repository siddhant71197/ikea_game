/**
 * ══════════════════════════════════════════════════════════════════════════
 *  THE MAZE — one plan, fifteen levels. Characters, and nothing else.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * There used to be three floors and a one-way arrow layer. Both are gone. This
 * is classic Pac-Man rules now: ONE maze, reused for every level, with all of
 * the difficulty coming out of tuning — speeds, frightened seconds, the wave
 * table. That is how the original did it, and it is why the original is
 * learnable: the player spends fifteen levels getting better at a board they
 * already know instead of re-learning a board every ninety seconds.
 *
 * Every string below is load-bearing geometry, and the specific damage a
 * plausible edit does is invisible from the outside:
 *
 *   - Adding a row silently needs a scrolling camera on a 20:9 phone, which
 *     this game does not have and will not get.
 *   - Opening a 2x2 square of floor turns a corridor into a ROOM, and a chaser
 *     that can be circled in a room is a chaser that can never corner you. The
 *     arcade property "no open 2x2 anywhere" is the whole reason a Pac-Man maze
 *     feels like a maze rather than a hall with pillars in it.
 *   - Deleting a dot moves the receipt's punchline, which is a NUMBER: the dots
 *     and the four medallions sum to exactly 100.
 *
 * So nothing here is edited without `node tools/validate-maze.ts` going green.
 * That tool re-derives everything from these strings alone and asserts fourteen
 * separate properties, among them that the walkable graph is connected, that
 * NOTHING is a dead end, and that an eaten chaser can always walk home.
 *
 * This file imports NOTHING. It is the bottom of the graph: pure data, no
 * colour, no brand, no behaviour. The tool, the compiler and the renderer all
 * read the same characters, so there is no second copy of the maze to drift.
 *
 * ─── LEGEND ────────────────────────────────────────────────────────────────
 *   #  room-set wall          .  floor + dot
 *   o  IKEA logo medallion    T  tunnel floor, no dot
 *   S  tunnel mouth           P  player spawn
 *   G  ghost-house interior   =  ghost-house gate
 *
 * There is no `flow` layer. There are no alcoves, no bridges and no bins.
 *
 * ─── WHY THE PLAN MIRRORS ──────────────────────────────────────────────────
 * The walls are an exact horizontal mirror, and the validator FAILS on a single
 * asymmetric cell. Half a plan is all a player has to learn, and a store you
 * can predict is a store you can run at speed. The four medallions mirror too.
 */

/** A room-set block. `dept` must be an id that exists in theme's DEPARTMENTS. */
export interface RoomRect {
  readonly dept: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface MazeSource {
  readonly cols: number;
  readonly rows: number;
  readonly tiles: readonly string[];
  readonly rooms: readonly RoomRect[];
  /** The two 'S' tile indices, row * cols + col. Walking off one arrives at the other. */
  readonly tunnel: readonly [number, number];
  /** Index of the '=' gate. */
  readonly gateTile: number;
  /** Where the lead chaser starts, and where the bonus item appears: above the gate. */
  readonly blinkyStart: number;
  /** The three seats inside the house, left to right. */
  readonly houseSeats: readonly number[];
  readonly spawnTile: number;
  readonly bonusTile: number;
}

/**
 * 13 x 17. The ceiling MAZE.colsMax/rowsMax allows, used whole: at 40px a cell
 * the plan is exactly 520 x 680 reference units, which fits the no-camera budget
 * on a 20:9 phone with the blue apron taking the slack.
 *
 * Read the shape rather than the characters. Two vertical tunnels at row 10 cut
 * the board in half horizontally; the house sits between them; the long open
 * rows (4, 8, 13, 15) are the escape lanes and every one of them runs the full
 * width. There is no pocket anywhere on the board — the validator proves it by
 * asserting every walkable tile has at least two ways out.
 */
export const MAZE_DEF: MazeSource = {
  cols: 13,
  rows: 17,
  tiles: [
    '#############',
    '#o.........o#',
    '#.##.###.##.#',
    '#.##.###.##.#',
    '#...........#',
    '#.##.#.#.##.#',
    '#....#.#....#',
    '##.#.#.#.#.##',
    '#...........#',
    '#.#.##=##.#.#',
    'STT.#GGG#.TTS',
    '#.#.#GGG#.#.#',
    '#.#.#####.#.#',
    '#.....P.....#',
    '#o##.#.#.##o#',
    '#...........#',
    '#############',
  ],

  /**
   * Every INTERIOR wall tile, tiled by exactly one rect — 24 rects over 53
   * tiles. This is not decoration: the renderer draws a room set per rect with a
   * department tint and a keyline, so a rect that overlaps another paints twice
   * and a wall no rect covers paints as a hole in the plan. The validator checks
   * the tiling is exact, so a wall edit that forgets this list cannot ship.
   *
   * Rects of area 4 or more get a department that can carry a painted label.
   * The 1x1 pillars are too small to letter, so their dept only supplies a tint.
   */
  rooms: [
    // The two big blocks either side of the top centre, and the centre itself.
    { dept: 'living', x: 2, y: 2, w: 2, h: 2 },
    { dept: 'lrstorage', x: 5, y: 2, w: 3, h: 2 },
    { dept: 'workspace', x: 9, y: 2, w: 2, h: 2 },
    // The upper-middle band: two stubs and the two long fins beside the centre.
    { dept: 'tableware', x: 2, y: 5, w: 2, h: 1 },
    { dept: 'kitchen', x: 5, y: 5, w: 1, h: 3 },
    { dept: 'dining', x: 7, y: 5, w: 1, h: 3 },
    { dept: 'cookware', x: 9, y: 5, w: 2, h: 1 },
    // Row 7's four pillars, the tightest weave on the board.
    { dept: 'decor', x: 1, y: 7, w: 1, h: 1 },
    { dept: 'decor', x: 3, y: 7, w: 1, h: 1 },
    { dept: 'decor', x: 9, y: 7, w: 1, h: 1 },
    { dept: 'decor', x: 11, y: 7, w: 1, h: 1 },
    // The house: two full-height flanks, the lintel stubs, and the floor slab.
    { dept: 'bedroom', x: 4, y: 9, w: 1, h: 4 },
    { dept: 'children', x: 8, y: 9, w: 1, h: 4 },
    { dept: 'organise', x: 5, y: 12, w: 3, h: 1 },
    { dept: 'lighting', x: 5, y: 9, w: 1, h: 1 },
    { dept: 'lighting', x: 7, y: 9, w: 1, h: 1 },
    // The pillars flanking the tunnel row.
    { dept: 'lighting', x: 2, y: 9, w: 1, h: 1 },
    { dept: 'lighting', x: 10, y: 9, w: 1, h: 1 },
    { dept: 'rugs', x: 2, y: 11, w: 1, h: 2 },
    { dept: 'rugs', x: 10, y: 11, w: 1, h: 2 },
    // The bottom band, below the spawn lane.
    { dept: 'textiles', x: 2, y: 14, w: 2, h: 1 },
    { dept: 'decor', x: 5, y: 14, w: 1, h: 1 },
    { dept: 'decor', x: 7, y: 14, w: 1, h: 1 },
    { dept: 'bedtex', x: 9, y: 14, w: 2, h: 1 },
  ],

  // r10 c0 and r10 c12. Both mouths sit on the border, which is the only place
  // the border is allowed to be anything but wall.
  tunnel: [130, 142],
  /** r9 c6. */
  gateTile: 123,
  /**
   * r8 c6, the tile directly above the gate. The lead chaser starts OUTSIDE the
   * house on it, and the bonus item appears on it — one tile, two jobs, both of
   * them "the middle of the board" in the sense the player already understands.
   */
  blinkyStart: 110,
  bonusTile: 110,
  /** r11 c5, c6, c7. */
  houseSeats: [148, 149, 150],
  /** r13 c6, four rows below the gate and centred. */
  spawnTile: 175,
};
