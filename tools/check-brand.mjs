/**
 * ══════════════════════════════════════════════════════════════════════════
 *  CHECK-BRAND — the brand contract, enforced.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The brief is "the entire game should feel as if it is made for IKEA, with the
 * brand colour, logo and name present wherever possible". That is not a
 * property anyone maintains by remembering. Seven screens get the logo and the
 * eighth quietly ships without it, and the person who notices is the client.
 *
 * So every brand string, product name, colour and asset path lives in exactly
 * one file, and this gate holds the line:
 *
 *   1  no colour literal outside config/theme.ts        (also in check-layering)
 *   2  no brand string outside config/theme.ts
 *   3  every duplicated value in index.html carries a `brand-sync:` marker
 *   3b THE MARKER'S VALUE IS VERIFIED, not just its presence   <- see below
 *   4  theme.ts actually defines the brand surface
 *   5  IKEA PRODUCT NAMES are brand strings too
 *   6  every asset path in theme.ts exists on disk and is non-empty
 *   7  every asset in theme.ts is actually USED by something in src/
 *   8  no warning red anywhere except on a price tag
 *   9  the current palette is never mixed with the pre-2019 one
 *
 * ── On rule 3b, which is a real fix ──
 * The equivalent gate in the three sibling games checks only that a
 * `brand-sync:` comment EXISTS within a few lines of a colour. It never checks
 * the value. So this passes there today:
 *
 *     <!-- brand-sync: BRAND.colors.blue -->
 *     <meta name="theme-color" content="#ff00ff" />
 *
 * Someone nudges the constant in theme.ts, forgets index.html, and the gate
 * reports success while the browser chrome is the old colour. Preventing
 * exactly that drift is the marker's entire purpose, and it currently cannot.
 * Here the marker is resolved against theme.ts and the value asserted, which
 * turns every marker from a suggestion into an assertion. Worth back-porting.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const THEME = join(SRC, 'config', 'theme.ts');
const HTML = join(ROOT, 'index.html');

let failures = 0;
function fail(file, line, msg) {
  failures++;
  console.error(`  ${relative(ROOT, file)}${line ? ':' + line : ''}  ${msg}`);
}

// Shared with check-layering; duplicated rather than imported so either gate
// can be run, moved or deleted without breaking the other.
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
      i++;
      continue;
    }
    if (state === 'line') {
      if (c === '\n') state = 'code';
      else out[i] = ' ';
      i++;
      continue;
    }
    if (c === '*' && d === '/') {
      out[i] = ' ';
      out[i + 1] = ' ';
      state = 'code';
      i += 2;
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

const themeRaw = readFileSync(THEME, 'utf8');
/**
 * Comment-free view of the theme. Rules that hunt for a WRONG value must read
 * this, not the raw source — otherwise the header comment explaining which
 * palette is wrong trips the rule that detects the wrong palette, and the gate
 * fails on its own documentation.
 */
const themeCode = blankNonCode(themeRaw);

// ─── Rules 1, 2, 5: containment ─────────────────────────────────────────────

const BRAND_RE = /\bIKEA\b/i;

/**
 * Product names are TRADEMARKS and leak exactly as much as the word IKEA does.
 * A re-skin that left BILLY in a renderer would ship another brand's game with
 * IKEA's furniture in it.
 *
 * Generated FROM the PRODUCTS table rather than hand-maintained, so adding a
 * product cannot silently escape the rule. The `u` flag is mandatory: Å Ä Ö
 * appear in half these names.
 */
const productNames = [...themeRaw.matchAll(/name:\s*'([A-ZÅÄÖ0-9+ ]{3,})'/g)].map((m) => m[1]);
const PRODUCT_RE =
  productNames.length > 0
    ? new RegExp(`\\b(?:${productNames.map((p) => p.replace(/[+]/g, '\\+')).join('|')})\\b`, 'u')
    : null;

const files = walk(SRC).filter((f) => f !== THEME);
for (const file of files) {
  const code = blankNonCode(readFileSync(file, 'utf8'));
  code.split('\n').forEach((text, i) => {
    if (BRAND_RE.test(text)) fail(file, i + 1, 'brand string outside config/theme.ts');
    if (PRODUCT_RE && PRODUCT_RE.test(text)) {
      fail(file, i + 1, 'IKEA product name outside config/theme.ts');
    }
  });
}

// ─── Rule 4: theme.ts defines the brand surface ─────────────────────────────

const REQUIRED = [
  ['IKEA blue', /#0058[aA]3/],
  ['IKEA yellow', /#[fF]{2}[dD][bB]00/],
  // The shipped logo's wordmark is #0058AB, eight units off the plate blue it
  // sits on. Asserting it here makes "someone tidied that up" a build failure
  // with a named reason instead of a mismatch in the logotest grid three weeks
  // later that nobody can trace.
  ['wordmark quirk #0058AB', /#0058[aA][bB]/],
  ['brand name', /IKEA/],
  ['departments', /DEPARTMENTS/],
  ['chasers', /CHASERS/],
  ['products', /PRODUCTS/],
  ['power-ups', /POWERUPS/],
  ['copy block', /COPY\s*=/],
  ['ad creative', /houseCreative/],
  ['save key', /SAVE_KEY/],
];
for (const [what, re] of REQUIRED) {
  if (!re.test(themeRaw)) fail(THEME, 0, `theme is missing ${what}`);
}

// ─── Rule 9: never mix the two IKEA identities ──────────────────────────────

/**
 * IKEA has two published colour pairs — the current #0058A3/#FFDB00 and the
 * pre-2019 #0051BA/#FFDA1A that every brand-colour aggregator still lists.
 * Mixing them is the most likely way this skin ends up subtly wrong, and it
 * survives review because both pairs "look like IKEA".
 */
if (/#0051[bB][aA]|#[fF]{2}[dD][aA]1[aA]/.test(themeCode)) {
  fail(THEME, 0, 'pre-2019 IKEA palette mixed with the current one');
}

// ─── Rule 8: no warning red ─────────────────────────────────────────────────

/**
 * "Forgiving, brand-safe, no shaming" is a design promise, and design promises
 * rot. This is the mechanical version: nothing in the game may be a warning
 * red. The allowlist is the real commercial-message price-tag tokens and the
 * Skapa `negative` token, which must exist in the palette but is referenced by
 * nothing.
 *
 * Without this, someone three months from now makes the closing clock red
 * because clocks are red, and the whole tone quietly goes with it.
 */
const RED_ALLOWLIST = new Set(['tagNew', 'tagLowerPrice', 'negative', 'priceTagFlash']);
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s, l];
}
/**
 * The band is TRUE RED — 345..360 and 0..12 degrees — not "anything warm".
 * IKEA's approved accents include several oranges (#F26A2F at 18 degrees is the
 * real `caution` token, and it is what the closing clock warms to), and an
 * amber clock is exactly the affectionate register this game wants. Catching
 * those would mean either deleting real Skapa tokens or growing an allowlist
 * until the rule means nothing. What must never appear is a saturated red on a
 * game state, and that is what this catches.
 */
for (const m of themeCode.matchAll(/(\w+):\s*'(#[0-9a-fA-F]{6})'/g)) {
  const [, key, hex] = m;
  if (RED_ALLOWLIST.has(key)) continue;
  const [h, s] = hexToHsl(hex);
  if ((h >= 345 || h <= 12) && s > 0.45) {
    fail(THEME, 0, `\`${key}\` (${hex}) is a warning red and is not on the price-tag allowlist`);
  }
}

// ─── Rules 6 and 7: assets exist, and are used ──────────────────────────────

/**
 * loadBrandAssets() NEVER rejects — a failed decode falls back to vector art.
 * That is correct at runtime and catastrophic at build time: a renamed or
 * mis-deployed asset produces a game that looks ALMOST right, and nobody
 * notices for a week. The runtime handles a flaky network; the gate handles a
 * wrong path. They are different problems and only one of them can be solved
 * here.
 */
const assetBlock = themeRaw.match(/assets:\s*\{([\s\S]*?)\n\s{2}\}/);
if (!assetBlock) {
  fail(THEME, 0, 'no BRAND.assets block found');
} else {
  const srcAll = files.map((f) => readFileSync(f, 'utf8')).join('\n');
  const genericAssetAccess =
    /BRAND\.assets\s*\[/.test(srcAll) && /keyof\s+typeof\s+BRAND\.assets/.test(srcAll);
  for (const m of assetBlock[1].matchAll(/(\w+):\s*'\.\/([^']+)'/g)) {
    const [, key, path] = m;
    const onDisk = join(ROOT, 'public', path);
    if (!existsSync(onDisk) || statSync(onDisk).size === 0) {
      fail(THEME, 0, `asset referenced but missing or empty: public/${path}`);
    }
    // The mirror rule. An asset key nothing references is a branded surface
    // that quietly went missing in a refactor — which is precisely the failure
    // "the logo present wherever possible" is exposed to.
    //
    // Generic indexing (`BRAND.assets[key]` over `keyof typeof BRAND.assets`)
    // counts as referencing all of them, and it counts HONESTLY: adding a key
    // to the table automatically enrols it, so the "quietly went missing" case
    // the rule exists to catch cannot happen through that path either.
    if (key === 'favicon' || key === 'square') continue; // index.html only
    if (genericAssetAccess || srcAll.includes(`assets.${key}`)) continue;
    fail(THEME, 0, `asset \`${key}\` is defined but nothing in src/ uses it`);
  }
}

// ─── Rule 3 + 3b: index.html markers exist AND match ────────────────────────

/**
 * Flatten theme.ts's exported object literals into a lookup of dotted paths.
 * A regex walk is enough by construction: this file is a flat set of `as const`
 * literals and rule 4 above asserts it stays that way.
 */
function flattenTheme(src) {
  const lines = src.split('\n');

  // Pass 1: BRAND.colors, so `C.blue` aliases downstream can be resolved. The
  // semantic COLORS layer is entirely aliases, so without this every marker
  // naming a COLORS token would be unresolvable and rule 3b would be dead.
  const shortColors = new Map();
  {
    let inColors = false;
    for (const line of lines) {
      if (/^\s{2}colors:\s*\{/.test(line)) {
        inColors = true;
        continue;
      }
      if (inColors) {
        if (/^\s{2}\},/.test(line)) break;
        const m = line.match(/^\s*(\w+):\s*'([^']*)'/);
        if (m) shortColors.set(m[1], m[2]);
      }
    }
  }

  const out = new Map();
  const stack = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const exp = line.match(/^export const (\w+)\s*[:=]/);
    if (exp) {
      stack.length = 0;
      stack.push(exp[1]);
      if (!line.includes('{')) stack.length = 0;
      continue;
    }
    if (stack.length === 0) continue;

    const open = line.match(/^\s*(\w+):\s*\{\s*$/);
    if (open) {
      stack.push(open[1]);
      continue;
    }

    const key = line.match(/^\s*(\w+):/);
    if (key) {
      const path = [...stack, key[1]].join('.');
      const inline = line.match(/^\s*\w+:\s*'([^']*)'/);
      if (inline) {
        out.set(path, inline[1]);
      } else {
        const alias = line.match(/^\s*\w+:\s*C\.(\w+)/);
        if (alias && shortColors.has(alias[1])) {
          out.set(path, shortColors.get(alias[1]));
        } else {
          // A value that wraps onto the following line — the long copy strings
          // do this. Without handling it, the accessibility line's marker
          // reports as unresolvable and the real check never runs.
          const next = lines[i + 1]?.match(/^\s*'([^']*)'/);
          if (next) out.set(path, next[1]);
        }
      }
    }

    if (/^\s*\},?\s*$/.test(line)) stack.pop();
    if (/^\}/.test(line)) stack.length = 0;
  }
  return out;
}

const tokens = flattenTheme(themeRaw);
const html = readFileSync(HTML, 'utf8');
const htmlLines = html.split('\n');
const MARKER_RE = /brand-sync:\s*([\w.]+)/;
/** How many lines after a marker the value may appear on. */
const MARKER_WINDOW = 4;

let markerCount = 0;
htmlLines.forEach((line, i) => {
  const m = MARKER_RE.exec(line);
  if (!m) return;
  markerCount++;
  const token = m[1];
  const value = tokens.get(token);
  if (value === undefined) {
    fail(HTML, i + 1, `brand-sync names \`${token}\`, which theme.ts does not export`);
    return;
  }
  // Whitespace-normalised on both sides: a long copy string is wrapped and
  // indented in the HTML, so a raw substring test would report drift on a line
  // that is in fact identical. What we are checking is the VALUE, not its
  // formatting.
  const flat = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const window = flat(htmlLines.slice(i, i + MARKER_WINDOW + 1).join(' '));
  const needle = flat(value);
  if (!window.includes(needle)) {
    fail(HTML, i + 1, `index.html has drifted: \`${token}\` is "${value}", not on these lines`);
  }
});

// The other half of rule 3: a duplicated value with NO marker at all.
const HTML_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/;
htmlLines.forEach((line, i) => {
  if (!HTML_COLOR_RE.test(line)) return;
  if (line.includes('brand-sync')) return;
  const before = htmlLines.slice(Math.max(0, i - MARKER_WINDOW), i + 1).join('\n');
  if (!MARKER_RE.test(before)) {
    fail(HTML, i + 1, 'colour in index.html with no brand-sync marker naming its constant');
  }
});

if (failures > 0) {
  console.error(`\ncheck-brand: ${failures} problem${failures === 1 ? '' : 's'}\n`);
  process.exit(1);
}
console.log(`check-brand: ok (${files.length} src files, ${markerCount} verified markers)`);
