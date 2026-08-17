/**
 * ══════════════════════════════════════════════════════════════════════════
 *  VALIDATE-MAZE — the fourteen properties that make a grid a PAC-MAN maze.
 * ══════════════════════════════════════════════════════════════════════════
 *
 *   node tools/validate-maze.ts
 *
 * The failure this exists to prevent is not "a wall in the wrong place". It is
 * a board that LOOKS fine, plays fine for forty seconds, and then turns out to
 * be un-Pac-Man in a way nobody can name while playing. Two examples, both of
 * which a human editor produces within about three wall moves:
 *
 *   - A DEAD END. Classic Pac-Man has exactly zero. One tile with a single exit
 *     is a tile a chaser can pin you in, in a game where the whole contract is
 *     that you are never cornered by geometry, only by bad driving.
 *   - An OPEN 2x2 SQUARE. Also zero in the original, on all four boards. Open a
 *     2x2 and the corridor becomes a ROOM: you can circle inside it forever, no
 *     chaser can ever close on you there, and the maze quietly stops being a
 *     maze and becomes a hall with pillars in it. This is the single property
 *     that keeps future edits maze-shaped, and it is invisible by eye.
 *
 * A program finds both in eight milliseconds. So they are checked here, and the
 * mirror is checked as a FAILURE rather than a warning, because a Pac-Man board
 * is symmetric and half a plan is all a player should have to learn.
 *
 * ─── WHY IT DOES NOT IMPORT THE MAZE COMPILER ──────────────────────────────
 * It parses config/floors.ts and nothing else. Validating through game/ would
 * mean a bug in the compiler could make a broken maze look valid — the check and
 * the thing being checked would share the same wrong idea. This file re-derives
 * walkability, adjacency, symmetry and the tunnel from the raw strings.
 *
 * Node 24 strips TS types natively, so this needs no bundler and no devDep.
 */

import { registerHooks } from 'node:module';

/**
 * src/ compiles under moduleResolution:"bundler" and imports extensionlessly.
 * Node's resolver wants the extension. One hook closes the gap rather than
 * littering the game with '.ts' suffixes to suit a tool.
 */
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (specifier.startsWith('.')) return nextResolve(specifier + '.ts', context);
      throw err;
    }
  },
});

const { MAZE_DEF } = await import('../src/config/floors.ts');
const { MAZE, UI, cellSizeFor } = await import('../src/config/tuning.ts');
const { DEPARTMENTS } = await import('../src/config/theme.ts');

type Rect = { dept: string; x: number; y: number; w: number; h: number };
type MazeSource = {
  cols: number;
  rows: number;
  tiles: readonly string[];
  rooms: readonly Rect[];
  tunnel: readonly [number, number];
  gateTile: number;
  blinkyStart: number;
  houseSeats: readonly number[];
  spawnTile: number;
  bonusTile: number;
};

const M = MAZE_DEF as MazeSource;

// ─── Legend ─────────────────────────────────────────────────────────────────

/** The whole vocabulary. Anything else is a typo, and a typo is a wall. */
const TILE_LEGAL = new Set([...'#.oTSPG=']);
/** Everything a player may stand on. Only '#' is not. */
const WALL = '#';

/** The dot band, and the total the receipt's punchline is derived from. */
const DOT_MIN = 88;
const DOT_MAX = 110;
const MEDALLIONS = 4;
const PICKUP_TOTAL = 100;

const DIRS = [
  { dx: 0, dy: -1 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 1, dy: 0 },
] as const;

// ─── Reporting ──────────────────────────────────────────────────────────────

let failures = 0;
const warnings: string[] = [];

function fail(r: number, c: number, msg: string): void {
  failures++;
  const at = r < 0 ? '' : ` r${r} c${c}`;
  console.error(`  maze${at}  ${msg}`);
}

function warn(msg: string): void {
  warnings.push(msg);
}

function done(): never {
  for (const w of warnings) console.warn(`  warn  ${w}`);
  console.error(`\nvalidate-maze: ${failures} problem${failures === 1 ? '' : 's'}\n`);
  process.exit(1);
}

// ─── 1. Shape and legend ────────────────────────────────────────────────────
//
// Everything downstream indexes with row * cols + col, so a ragged row is not a
// cosmetic problem: it silently shifts every declared tile index by one.

const { cols, rows } = M;

if (cols !== MAZE.colsMax || rows !== MAZE.rowsMax) {
  fail(-1, -1, `maze is ${cols}x${rows}, tuning's MAZE says ${MAZE.colsMax}x${MAZE.rowsMax}`);
}
if (M.tiles.length !== rows) {
  fail(-1, -1, `tiles has ${M.tiles.length} strings, expected ${rows}`);
  done();
}
for (let r = 0; r < rows; r++) {
  const line = M.tiles[r] ?? '';
  if (line.length !== cols) {
    fail(r, -1, `row is ${line.length} chars, expected ${cols}`);
    continue;
  }
  for (let c = 0; c < cols; c++) {
    const ch = line[c] ?? '';
    if (!TILE_LEGAL.has(ch)) fail(r, c, `illegal char '${ch}'`);
  }
}
if (failures > 0) done();

const n = cols * rows;
const at = (r: number, c: number): string => (M.tiles[r] ?? '')[c] ?? WALL;
const rc = (i: number): [number, number] => [Math.floor(i / cols), i % cols];
const walkable = (r: number, c: number): boolean =>
  r >= 0 && c >= 0 && r < rows && c < cols && at(r, c) !== WALL;
const walkableAt = (i: number): boolean => walkable(...rc(i));

const counts = new Map<string, number>();
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) counts.set(at(r, c), (counts.get(at(r, c)) ?? 0) + 1);
}
const cnt = (ch: string): number => counts.get(ch) ?? 0;

// ─── 2. The no-camera budget ────────────────────────────────────────────────
//
// Verbatim from the three-floor version, because the constraint did not change
// when the floors did: the whole maze is on screen or the game needs a camera,
// and it is not getting one.

const cell = cellSizeFor(cols, rows, MAZE.worstFieldW);
const budgetW = MAZE.worstFieldW - 2 * UI.mazeMarginX;
const eps = 1e-9;
if (cell * cols > budgetW + eps) {
  fail(-1, -1, `${cols} cols x ${cell.toFixed(2)}px = ${(cell * cols).toFixed(1)} > ${budgetW} — needs a camera`);
}
if (cell * rows > MAZE.height + eps) {
  fail(-1, -1, `${rows} rows x ${cell.toFixed(2)}px = ${(cell * rows).toFixed(1)} > ${MAZE.height} — needs a camera`);
}
if (cell !== 40) {
  fail(-1, -1, `cell is ${cell}, not 40 — the whole art pipeline is drawn against a 40-unit cell`);
}

// ─── 3. Border sealed except the two tunnel mouths ──────────────────────────

for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    if (r !== 0 && r !== rows - 1 && c !== 0 && c !== cols - 1) continue;
    const ch = at(r, c);
    if (ch !== WALL && ch !== 'S') fail(r, c, `border leaks: '${ch}' (only '#' or a tunnel mouth 'S' may sit on the border)`);
  }
}

// ─── 4. Horizontal mirror — a FAILURE ───────────────────────────────────────
//
// Warned about in the old three-floor tool. Promoted, because "symmetric" is
// not a style preference in this genre: it is how the board becomes learnable,
// and one asymmetric cell is a bug in a plan nobody will ever spot by eye.

let asym = 0;
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols >> 1; c++) {
    if ((at(r, c) === WALL) !== (at(r, cols - 1 - c) === WALL)) {
      asym++;
      if (asym <= 8) fail(r, c, `breaks the horizontal mirror: '${at(r, c)}' faces '${at(r, cols - 1 - c)}' at c${cols - 1 - c}`);
    }
  }
}
if (asym > 8) fail(-1, -1, `${asym} cells break the horizontal mirror in total`);

// ─── The graph ──────────────────────────────────────────────────────────────
//
// One undirected graph. There are no arrows any more, and the gate does not
// block: an eaten chaser walks through it and a live one walks out of it, so
// the gate is an edge in every graph this tool builds.

const [tunA, tunB] = M.tunnel;

const adj: (number[] | null)[] = new Array(n).fill(null);
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    if (!walkable(r, c)) continue;
    const out: number[] = [];
    for (const d of DIRS) if (walkable(r + d.dy, c + d.dx)) out.push((r + d.dy) * cols + (c + d.dx));
    adj[r * cols + c] = out;
  }
}
// The tunnel is one edge, traversed in both directions, and it is what saves the
// two mouths from being dead ends — which is exactly what it is for.
if (walkableAt(tunA) && walkableAt(tunB)) {
  (adj[tunA] as number[]).push(tunB);
  (adj[tunB] as number[]).push(tunA);
}

const bfs = (start: number): Uint8Array => {
  const seen = new Uint8Array(n);
  if (adj[start] === null) return seen;
  seen[start] = 1;
  const q = [start];
  while (q.length > 0) {
    const v = q.pop() ?? 0;
    for (const w of adj[v] ?? []) {
      if (seen[w] === 1) continue;
      seen[w] = 1;
      q.push(w);
    }
  }
  return seen;
};

// ─── 5. Plain connectivity ──────────────────────────────────────────────────

let firstWalk = -1;
for (let i = 0; i < n; i++) {
  if (adj[i] !== null) {
    firstWalk = i;
    break;
  }
}
if (firstWalk < 0) {
  fail(-1, -1, `no walkable tiles at all`);
  done();
}
{
  const seen = bfs(firstWalk);
  let stranded = 0;
  for (let i = 0; i < n; i++) {
    if (adj[i] === null || seen[i] === 1) continue;
    stranded++;
    if (stranded <= 6) {
      const [r, c] = rc(i);
      fail(r, c, `'${at(r, c)}' is cut off from the rest of the maze`);
    }
  }
  if (stranded > 6) fail(-1, -1, `${stranded} walkable tiles are cut off in total`);
}

// ─── 6. No dead ends, anywhere, with no exemptions ──────────────────────────

for (let i = 0; i < n; i++) {
  if (adj[i] === null) continue;
  const deg = (adj[i] as number[]).length;
  const [r, c] = rc(i);
  if (deg === 0) fail(r, c, `SEALED: '${at(r, c)}' has no walkable neighbour at all`);
  else if (deg === 1) fail(r, c, `dead end: '${at(r, c)}' has exactly one way out — Pac-Man mazes have none`);
}

// ─── 7. No open 2x2 outside the ghost house ─────────────────────────────────
//
// The house IS a room, deliberately: the chasers mill about in it. Everywhere
// else, four mutually adjacent floor tiles mean the player can orbit a point
// and never be caught, which is not a difficulty bug — it is the genre leaving.

const houseish = (r: number, c: number): boolean => at(r, c) === 'G' || at(r, c) === '=';
let squares = 0;
for (let r = 0; r < rows - 1; r++) {
  for (let c = 0; c < cols - 1; c++) {
    const quad = [
      [r, c],
      [r, c + 1],
      [r + 1, c],
      [r + 1, c + 1],
    ] as const;
    if (!quad.every(([qr, qc]) => walkable(qr, qc))) continue;
    if (quad.every(([qr, qc]) => houseish(qr, qc))) continue;
    squares++;
    fail(r, c, `open 2x2 block at r${r}..r${r + 1} c${c}..c${c + 1} — that is a room, not a corridor`);
  }
}

// ─── 8. The ghost house ─────────────────────────────────────────────────────

const gates: number[] = [];
for (let i = 0; i < n; i++) if (at(...rc(i)) === '=') gates.push(i);
if (gates.length !== 1) fail(-1, -1, `${gates.length} gates ('='), must be exactly 1`);
for (const g of gates) {
  const [r, c] = rc(g);
  if (!walkable(r - 1, c)) fail(r, c, `gate '=' has no walkable tile directly above it — the chasers cannot leave`);
  if (at(r + 1, c) !== 'G') fail(r, c, `gate '=' has no 'G' directly below it`);
}
if (g0(M.gateTile) !== '=') fail(...rc(M.gateTile), `gateTile ${M.gateTile} is '${g0(M.gateTile)}', not '='`);

const gCount = cnt('G');
if (gCount < 4 || gCount > 8) fail(-1, -1, `ghost house has ${gCount} 'G' tiles, band is 4..8`);

{
  // 4-connected, and touching the outside world through the gate and nothing
  // else. A second doorway would let a chaser leave without the release timer,
  // which is the mechanic the whole early game is paced by.
  const gs: number[] = [];
  for (let i = 0; i < n; i++) if (at(...rc(i)) === 'G') gs.push(i);
  if (gs.length > 0) {
    const inHouse = new Set(gs);
    const seen = new Set<number>([gs[0] ?? 0]);
    const q = [gs[0] ?? 0];
    while (q.length > 0) {
      const v = q.pop() ?? 0;
      const [r, c] = rc(v);
      for (const d of DIRS) {
        const j = (r + d.dy) * cols + (c + d.dx);
        if (!inHouse.has(j) || seen.has(j)) continue;
        seen.add(j);
        q.push(j);
      }
    }
    if (seen.size !== gs.length) {
      fail(-1, -1, `ghost house 'G' tiles form ${gs.length - seen.size} disconnected stragglers — the house must be one room`);
    }
    for (const i of gs) {
      const [r, c] = rc(i);
      for (const d of DIRS) {
        const nr = r + d.dy;
        const nc = c + d.dx;
        const j = nr * cols + nc;
        if (inHouse.has(j) || !walkable(nr, nc)) continue;
        if (at(nr, nc) !== '=') {
          fail(nr, nc, `ghost house leaks: '${at(nr, nc)}' touches the house and is not the gate`);
        }
      }
    }
  }
}

// ─── 9. The tunnel ──────────────────────────────────────────────────────────

const mouths: number[] = [];
for (let i = 0; i < n; i++) if (at(...rc(i)) === 'S') mouths.push(i);
if (mouths.length !== 2) fail(-1, -1, `${mouths.length} tunnel mouths ('S'), must be exactly 2`);

let tunnelRow = -1;
if (mouths.length === 2) {
  const [aI, bI] = mouths as [number, number];
  const [ar, ac] = rc(aI);
  const [br, bc] = rc(bI);
  if (ar !== br) fail(ar, ac, `the two 'S' are on rows ${ar} and ${br} — a tunnel joins one row to itself`);
  else tunnelRow = ar;
  if (ac !== 0 || bc !== cols - 1) fail(ar, ac, `the 'S' pair is at c${ac}/c${bc}, must be c0 and c${cols - 1}`);
  const declared = new Set<number>([tunA, tunB]);
  if (declared.size !== 2 || !declared.has(aI) || !declared.has(bI)) {
    fail(-1, -1, `tunnel is declared [${tunA}, ${tunB}] but the 'S' tiles are [${aI}, ${bI}]`);
  }
}

// Every 'T' sits on the tunnel row, hangs off a mouth in an unbroken run, and
// carries no dot: a tunnel you can farm dots in is a tunnel worth camping.
{
  let reachedFromMouth = 0;
  if (tunnelRow >= 0) {
    for (const [start, step] of [
      [1, 1],
      [cols - 2, -1],
    ] as const) {
      for (let c = start; c >= 0 && c < cols && at(tunnelRow, c) === 'T'; c += step) reachedFromMouth++;
    }
  }
  let tees = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (at(r, c) !== 'T') continue;
      tees++;
      if (r !== tunnelRow) {
        fail(r, c, `'T' is not on the tunnel row (r${tunnelRow})`);
        continue;
      }
      const fromMouth = Math.min(c, cols - 1 - c);
      if (fromMouth > 3) fail(r, c, `'T' is ${fromMouth} tiles from the nearest mouth, max is 3`);
    }
  }
  if (tees !== reachedFromMouth) {
    fail(tunnelRow, -1, `the tunnel run is broken: ${tees} 'T' tiles but only ${reachedFromMouth} hang off a mouth unbroken — a '.' inside the tunnel is a dot you can camp`);
  }
}

// ─── 10. The four medallions ────────────────────────────────────────────────

if (cnt('o') !== MEDALLIONS) fail(-1, -1, `${cnt('o')} medallions ('o'), must be exactly ${MEDALLIONS}`);
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    if (at(r, c) !== 'o') continue;
    const outerCol = c <= 2 || c >= cols - 3;
    const outerRow = r <= 3 || r >= rows - 4;
    if (!outerCol || !outerRow) {
      fail(r, c, `medallion is not in an outer quarter — the four corners are where the run-away routes start`);
    }
    if (at(r, cols - 1 - c) !== 'o') fail(r, c, `medallion has no mirror partner at c${cols - 1 - c}`);
  }
}

// ─── 11. The declared tiles ─────────────────────────────────────────────────

function g0(i: number): string {
  if (i < 0 || i >= n) return '?';
  return at(...rc(i));
}

if (cnt('P') !== 1) fail(-1, -1, `${cnt('P')} player spawns ('P'), must be exactly 1`);

for (const [name, idx] of [
  ['spawnTile', M.spawnTile],
  ['bonusTile', M.bonusTile],
  ['blinkyStart', M.blinkyStart],
  ['tunnel[0]', tunA],
  ['tunnel[1]', tunB],
  ...M.houseSeats.map((s, k) => [`houseSeats[${k}]`, s] as const),
] as const) {
  if (idx < 0 || idx >= n) {
    fail(-1, -1, `${name} = ${idx} is outside the ${cols}x${rows} grid`);
    continue;
  }
  if (!walkableAt(idx)) fail(...rc(idx), `${name} = ${idx} indexes '${g0(idx)}', which is a wall`);
}
if (g0(M.spawnTile) !== 'P') fail(...rc(M.spawnTile), `spawnTile ${M.spawnTile} is '${g0(M.spawnTile)}', not the 'P'`);
for (let k = 0; k < M.houseSeats.length; k++) {
  const s = M.houseSeats[k] ?? -1;
  if (g0(s) !== 'G') fail(...rc(s), `houseSeats[${k}] = ${s} is '${g0(s)}', not a 'G' inside the house`);
}
if (gates.length === 1) {
  const above = (gates[0] ?? 0) - cols;
  if (M.blinkyStart !== above) {
    fail(...rc(M.blinkyStart), `blinkyStart is ${M.blinkyStart}, must be ${above} — the tile directly above the gate`);
  }
}

// ─── 12. The dot count ──────────────────────────────────────────────────────

const dots = cnt('.');
if (dots < DOT_MIN || dots > DOT_MAX) {
  fail(-1, -1, `${dots} dots, band is ${DOT_MIN}..${DOT_MAX} — below it a level ends before the wave table gets interesting, above it a clear is a chore`);
}
if (dots + cnt('o') !== PICKUP_TOTAL) {
  fail(-1, -1, `${dots} dots + ${cnt('o')} medallions = ${dots + cnt('o')}, must be exactly ${PICKUP_TOTAL} — the receipt's headline is that number`);
}

// ─── 13. Rooms cover every interior wall exactly once ───────────────────────

const cover = new Int32Array(n);
for (const room of M.rooms) {
  if (!DEPARTMENTS.some((d) => d.id === room.dept)) {
    fail(room.y, room.x, `rooms: dept '${room.dept}' is not in theme's DEPARTMENTS`);
  }
  for (let r = room.y; r < room.y + room.h; r++) {
    for (let c = room.x; c < room.x + room.w; c++) {
      if (r < 0 || c < 0 || r >= rows || c >= cols) {
        fail(r, c, `rooms: '${room.dept}' rect runs off the grid`);
        continue;
      }
      if (at(r, c) !== WALL) fail(r, c, `rooms: '${room.dept}' covers '${at(r, c)}', which is not a wall`);
      cover[r * cols + c] = (cover[r * cols + c] ?? 0) + 1;
    }
  }
}
for (let r = 1; r < rows - 1; r++) {
  for (let c = 1; c < cols - 1; c++) {
    if (at(r, c) !== WALL) continue;
    const k = cover[r * cols + c] ?? 0;
    if (k !== 1) fail(r, c, `interior wall is covered by ${k} room rects, must be exactly 1`);
  }
}

// ─── 14. The eyes graph ─────────────────────────────────────────────────────
//
// An eaten chaser walks home as a pair of eyes, through the gate. If any tile
// it can be eaten on cannot reach the house, the eyes wander forever and the
// level deadlocks with the player unable to do anything about it.

{
  let seat = -1;
  for (let i = 0; i < n; i++) {
    if (at(...rc(i)) === 'G') {
      seat = i;
      break;
    }
  }
  if (seat >= 0) {
    const seen = bfs(seat);
    let orphans = 0;
    for (let i = 0; i < n; i++) {
      if (adj[i] === null || seen[i] === 1) continue;
      orphans++;
      if (orphans <= 6) {
        const [r, c] = rc(i);
        fail(r, c, `eyes graph: '${at(r, c)}' cannot reach the house — an eaten chaser here deadlocks forever`);
      }
    }
    if (orphans > 6) fail(-1, -1, `eyes graph: ${orphans} tiles cannot reach the house in total`);
  }
}

// ─── Report ─────────────────────────────────────────────────────────────────

if (failures > 0) done();
for (const w of warnings) console.warn(`  warn  ${w}`);

let walk = 0;
let interiorWalls = 0;
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    if (walkable(r, c)) walk++;
    else if (r > 0 && c > 0 && r < rows - 1 && c < cols - 1) interiorWalls++;
  }
}

const pad = (s: string, w: number): string => s.padStart(w);
const KEYS = ['.', 'o', 'T', 'S', 'P', 'G', '=', '#'] as const;

console.log('validate-maze: ok — 14 properties, one maze, fifteen levels\n');
console.log(`  ${'grid'.padEnd(9)}${pad(`${cols}x${rows}`, 8)}`);
console.log(`  ${'cell'.padEnd(9)}${pad(cell.toFixed(1), 8)}  (budget ${budgetW} x ${MAZE.height})`);
console.log(`  ${'walkable'.padEnd(9)}${pad(String(walk), 8)}`);
console.log(`  ${'rooms'.padEnd(9)}${pad(String(M.rooms.length), 8)}  rects over ${interiorWalls} interior wall tiles`);
console.log(`  ${'squares'.padEnd(9)}${pad(String(squares), 8)}  open 2x2 blocks outside the house`);
console.log(`  ${'mirror'.padEnd(9)}${pad(String(asym), 8)}  asymmetric cells\n`);
console.log(`  ${KEYS.map((k) => pad(k, 5)).join('')}`);
console.log(`  ${KEYS.map((k) => pad(String(cnt(k)), 5)).join('')}\n`);
console.log(`  pickups: ${dots} dots + ${cnt('o')} medallions = ${dots + cnt('o')}  (dot band ${DOT_MIN}..${DOT_MAX})`);
