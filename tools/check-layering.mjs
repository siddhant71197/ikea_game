/**
 * ══════════════════════════════════════════════════════════════════════════
 *  CHECK-LAYERING — the dependency direction, enforced.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The failure this prevents is silent and expensive: someone reaches for
 * `window` inside `src/game/` because it is right there, and the headless
 * harnesses stop being able to import the real engine. Nothing breaks in the
 * browser, so nobody notices until `tools/validate-maze.ts` needs a DOM stub —
 * at which point the honest fix is a week of untangling and the tempting fix is
 * to write the stub, and the stub is how a codebase stops being testable.
 *
 * So: `config <- core <- game <- render/scenes/input`, one way, checked.
 *
 * Also enforced here because there is nowhere better and they are the same kind
 * of rule:
 *   - `shadowBlur` and `ctx.filter` appear nowhere. Both are Canvas2D perf
 *     cliffs on mid-tier Android, and both are also absent from IKEA's flat
 *     visual language, so there is no reading under which we want them.
 *   - no gradients, for the second of those two reasons.
 *   - no colour literal outside config/theme.ts.
 *
 * Comments and strings are blanked before matching, so a header comment that
 * discusses `shadowBlur` (like this one does) is documentation, not a leak.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SRC = join(ROOT, 'src');

let failures = 0;

function fail(file, line, msg) {
  failures++;
  console.error(`  ${relative(ROOT, file)}:${line}  ${msg}`);
}

/**
 * Replace comment and string bodies with spaces, preserving length and line
 * breaks so reported line numbers stay true. Without this every rule below
 * fires on its own explanatory comment.
 */
function blankNonCode(src) {
  const out = src.split('');
  let i = 0;
  const n = src.length;
  let state = 'code';
  let quote = '';
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (state === 'code') {
      if (c === '/' && d === '/') {
        state = 'line';
        out[i] = ' ';
        out[i + 1] = ' ';
        i += 2;
        continue;
      }
      if (c === '/' && d === '*') {
        state = 'block';
        out[i] = ' ';
        out[i + 1] = ' ';
        i += 2;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        state = 'string';
        quote = c;
        i++;
        continue;
      }
      i++;
      continue;
    }
    if (state === 'line') {
      if (c === '\n') state = 'code';
      else out[i] = ' ';
      i++;
      continue;
    }
    if (state === 'block') {
      if (c === '*' && d === '/') {
        out[i] = ' ';
        out[i + 1] = ' ';
        state = 'code';
        i += 2;
        continue;
      }
      if (c !== '\n') out[i] = ' ';
      i++;
      continue;
    }
    // string
    if (c === '\\') {
      out[i] = ' ';
      if (i + 1 < n && src[i + 1] !== '\n') out[i + 1] = ' ';
      i += 2;
      continue;
    }
    if (c === quote) {
      state = 'code';
      i++;
      continue;
    }
    if (c !== '\n') out[i] = ' ';
    i++;
  }
  return out.join('');
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (p.endsWith('.ts')) acc.push(p);
  }
  return acc;
}

function layerOf(file) {
  const rel = relative(SRC, file);
  return rel.split(sep)[0] ?? '';
}

// ─── The rules ──────────────────────────────────────────────────────────────

/**
 * What each layer is allowed to import FROM. `config` is the bottom of the
 * graph and imports only core/types; core knows config; game knows both; the
 * presentation layers know everything below them but never each other's
 * internals in the wrong direction.
 */
const ALLOWED_IMPORTS = {
  config: ['config', 'core'],
  core: ['config', 'core'],
  game: ['config', 'core', 'game'],
  input: ['config', 'core', 'game', 'input'],
  // render may READ game — the documented direction is
  // config <- core <- game <- render/scenes, and a maze renderer that cannot
  // see the maze would mean duplicating its data shape. What must never happen
  // is the reverse, and that is the edge this table actually guards.
  render: ['config', 'core', 'game', 'render'],
  scenes: ['config', 'core', 'game', 'input', 'render', 'scenes', 'ui'],
  ui: ['config', 'core', 'render', 'ui'],
  debug: ['config', 'core', 'game', 'input', 'render', 'scenes', 'ui', 'debug'],
};

/**
 * Browser globals that must not appear in the pure layers. The whitelist is
 * deliberately tiny and each entry is a considered exception rather than a
 * convenience:
 *   core/storage.ts   localStorage + matchMedia — reading a save IS a platform
 *                     act, and confining it to one file is what keeps the rest
 *                     of core portable.
 *   core/loop.ts      requestAnimationFrame — the loop is the one thing that
 *                     genuinely cannot exist without a frame clock.
 */
const FORBIDDEN_GLOBALS = [
  'document',
  'window',
  'navigator',
  'localStorage',
  'sessionStorage',
  'requestAnimationFrame',
  'performance',
];
const GLOBAL_EXEMPT = {
  'core/storage.ts': ['localStorage', 'window'],
  'core/loop.ts': ['requestAnimationFrame', 'performance'],
};

const PURE_LAYERS = new Set(['config', 'core', 'game']);

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/;
const THEME_FILE = join(SRC, 'config', 'theme.ts');

const BANNED_CALLS = [
  ['shadowBlur', 'the worst Canvas2D perf cliff on mid-tier Android'],
  ['shadowColor', 'implies shadowBlur'],
  ['ctx.filter', 'forces an offscreen compositing pass'],
  ['createLinearGradient', 'IKEA has no gradients'],
  ['createRadialGradient', 'IKEA has no gradients'],
];

const files = walk(SRC);

for (const file of files) {
  const raw = readFileSync(file, 'utf8');
  const code = blankNonCode(raw);
  const lines = code.split('\n');
  const rawLines = raw.split('\n');
  const layer = layerOf(file);
  const rel = relative(SRC, file).split(sep).join('/');

  // ── Rule 1: import direction ──
  const allowed = ALLOWED_IMPORTS[layer];
  if (allowed) {
    const importRe = /from\s+['"]([^'"]+)['"]/g;
    // Imports live in strings, which blankNonCode erases — so this one rule
    // reads the raw source, and compensates by skipping commented-out lines.
    rawLines.forEach((text, i) => {
      if (text.trim().startsWith('*') || text.trim().startsWith('//')) return;
      let m;
      importRe.lastIndex = 0;
      while ((m = importRe.exec(text)) !== null) {
        const spec = m[1];
        if (!spec.startsWith('.')) continue;
        // RESOLVE the specifier against the importing file's directory before
        // reading a layer off it. Taking the first path segment instead looks
        // right and is wrong: `../ui` from render/art/ is render/ui.ts, not the
        // ui/ layer, and a gate that cries wolf on correct code gets switched
        // off.
        const resolved = relative(SRC, join(file, '..', spec)).split(sep);
        const target = resolved[0] ?? '';
        if (!Object.prototype.hasOwnProperty.call(ALLOWED_IMPORTS, target)) continue;
        if (!allowed.includes(target)) {
          fail(file, i + 1, `${layer}/ may not import from ${target}/  (${spec})`);
        }
      }
    });
  }

  // ── Rule 2: no browser globals in the pure layers ──
  if (PURE_LAYERS.has(layer)) {
    const exempt = GLOBAL_EXEMPT[rel] ?? [];
    for (const g of FORBIDDEN_GLOBALS) {
      if (exempt.includes(g)) continue;
      const re = new RegExp(`\\b${g}\\b`);
      lines.forEach((text, i) => {
        if (re.test(text)) {
          fail(
            file,
            i + 1,
            `${layer}/ touches \`${g}\` — this layer must run under bare Node`,
          );
        }
      });
    }
    // Math.random is its own rule: it is not a browser global, it is a
    // REPRODUCIBILITY leak. A seeded replay that reaches for it is not a replay.
    lines.forEach((text, i) => {
      if (/\bMath\s*\.\s*random\b/.test(text)) {
        fail(file, i + 1, `${layer}/ uses Math.random — use makeRng() so runs replay`);
      }
    });
  }

  // ── Rule 3: no colour literal outside theme.ts ──
  if (file !== THEME_FILE) {
    rawLines.forEach((text, i) => {
      if (text.trim().startsWith('*') || text.trim().startsWith('//')) return;
      if (COLOR_RE.test(text)) {
        fail(file, i + 1, 'colour literal outside config/theme.ts');
      }
    });
  }

  // ── Rule 4: the banned canvas calls ──
  for (const [needle, why] of BANNED_CALLS) {
    lines.forEach((text, i) => {
      if (text.includes(needle)) fail(file, i + 1, `\`${needle}\` is banned — ${why}`);
    });
  }
}

if (failures > 0) {
  console.error(`\ncheck-layering: ${failures} problem${failures === 1 ? '' : 's'}\n`);
  process.exit(1);
}
console.log(`check-layering: ok (${files.length} files)`);
