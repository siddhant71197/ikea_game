/**
 * ══════════════════════════════════════════════════════════════════════════
 *  MARK — the IKEA logo, and the three tiers that guarantee it is on screen.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * THE PREMISE MOST PEOPLE GET WRONG, and the reason this file leads with it:
 *
 *   IT IS NOT A YELLOW OVAL WITH A BLUE OUTLINE.
 *
 *   It is a SOLID BLUE RECTANGLE WITH SQUARE CORNERS containing an INSET YELLOW
 *   ELLIPSE. The "blue outline" people think they see is simply the blue plate
 *   showing through around the ellipse. Rebuild it as a stroked oval and you get
 *   a mark with rounded corners, a uniform ring, and no plate — which is wrong
 *   in three ways at once and reads as a knock-off at any size.
 *
 * THE SECOND MOST-MISSED DETAIL: THE MARGIN IS ANISOTROPIC.
 *
 *   1.92 units left and right. 2.33 units top and bottom. The vertical margin is
 *   21% thicker than the horizontal one. A uniform inset — the obvious thing to
 *   write — makes the ellipse too tall for its plate, and the whole mark reads
 *   as subtly squashed in a way people notice and cannot name. This is THE
 *   detail that separates a hand-rebuilt IKEA logo from the real one, so the
 *   geometry below states both margins as named constants rather than deriving
 *   one inset from the other.
 *
 * THE THIRD: THE WORDMARK IS A DIFFERENT BLUE FROM THE PLATE.
 *
 *   Plate #0058A3, wordmark #0058AB. Eight units apart. That is a genuine quirk
 *   of the shipped production asset, not a mistake. DO NOT normalise it: the
 *   inlined SVG below and the raster PNG would then differ by a hair with no
 *   explanation anywhere in the repo. Both live in theme.ts as `blue` and
 *   `blueWordmark`.
 *
 * ─── THE THREE TIERS ────────────────────────────────────────────────────────
 *
 * TIER 1  Bucket-cached raster from public/brand/*.png. Bake once per (asset,
 *         bucket, dpr) and blit thereafter. Buckets are LONG-EDGE sizes in
 *         reference units and we always pick the smallest bucket >= requested,
 *         so the blit MINIFIES and never magnifies — magnification is the
 *         artifact you actually see. LRU-evicted above a byte ceiling, and it
 *         will NEVER evict the last raster standing: dropping it would fall the
 *         whole game down a tier for one frame, which reads as a flicker.
 *
 * TIER 0.5  The real SVG, inlined as a module constant and encodeURIComponent'd
 *         into a data URI. IT NEVER TOUCHES THE NETWORK, so it can never 404,
 *         never time out, and never lose a race with first paint. It is the
 *         source the raster cache falls back to when the PNG is missing, which
 *         is the common case in a fresh checkout where public/brand/ holds the
 *         SVG and nothing else.
 *
 * TIER 0  Canvas paths: one fillRect for the plate, one ellipse for the field,
 *         AND DELIBERATELY NO WORDMARK. See drawVectorMark() for why that is the
 *         right call and not a shortcut.
 *
 * loadBrandAssets() NEVER REJECTS. A failed decode resolves to null and the mark
 * degrades one tier. A rejected promise on the boot path is an unhandled
 * rejection between the splash and the first frame — i.e. a black screen —
 * caused by a decorative PNG. That trade is never worth making.
 */

import { BRAND, MARK_SVG, TRACKING } from '../config/theme';
import { RENDER } from '../config/tuning';
import { drawTracked } from './ui';

const TAU = Math.PI * 2;

// ─── Real geometry, from the shipped asset ──────────────────────────────────

/** viewBox 0 0 98.36 40. */
const VB_W = 98.36;
const VB_H = 40;

/** THE ANISOTROPIC MARGIN. Do not collapse these into one number. */
const MARGIN_X = 1.92;
const MARGIN_Y = 2.33;

/** cx 49.18, cy 20, rx 47.26, ry 17.67 — stated as the plate minus its margin. */
const EL_RX = VB_W / 2 - MARGIN_X;
const EL_RY = VB_H / 2 - MARGIN_Y;

/** width / height of the full lockup. 2.459. */
export const MARK_ASPECT = VB_W / VB_H;

/** The height the mark occupies when drawn `w` reference units wide. */
export function markHeight(w: number): number {
  return w / MARK_ASPECT;
}

// ─── Tier 0.5: the inlined SVG ──────────────────────────────────────────────

/**
 * The production asset, verbatim. Its three paths are, in order: the blue plate,
 * the yellow ellipse, and the wordmark in #0058AB.
 *
 * Kept as one string rather than assembled from theme tokens on purpose — this
 * is a faithful copy of a shipped file, and templating brand colours into it
 * would make a re-skin silently produce a mark that is no longer the mark.
 */
// The artwork itself lives in theme.ts, with every other brand asset.


/**
 * charset=utf-8 and encodeURIComponent rather than btoa: the markup is ASCII
 * today, but btoa throws on any non-Latin1 character, and a future edit adding
 * a Swedish diacritic to a <title> would turn a decorative asset into a boot
 * exception. Percent-encoding cannot.
 */
const MARK_SVG_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(MARK_SVG)}`;

// ─── Tier 1: the bucket raster cache ────────────────────────────────────────

export type BrandKey = keyof typeof BRAND.assets;

const KEYS: readonly BrandKey[] = ['logo', 'wordmarkBlue', 'wordmarkWhite', 'square', 'favicon'];

/**
 * LONG-EDGE sizes in reference units. bucketFor() picks the smallest bucket that
 * is >= the requested size, so every blit minifies.
 */
const BUCKETS = [16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512] as const;

const MAX_CACHE_BYTES = 6 * 1024 * 1024;

interface Baked {
  canvas: HTMLCanvasElement;
  /** Source aspect (w/h), so a blit can never stretch a decoded asset. */
  aspect: number;
  bytes: number;
  used: number;
}

/** Decoded source per asset key. null once its decode has failed permanently. */
const sources = new Map<BrandKey, HTMLImageElement | null>();

/** The tier-0.5 image. Shared fallback source for the mark cuts. */
let svgImage: HTMLImageElement | null = null;

/**
 * NESTED MAPS, not a `${key}:${bucket}` composite key. The mark is blitted on
 * every masthead frame and on the receipt several times over; a composite key
 * would allocate one string per blit per frame, which is exactly the steady
 * garbage drip that shows up as a stutter and never as a spike. Number keys on
 * the inner map allocate nothing.
 */
const rasters = new Map<BrandKey, Map<number, Baked>>();

/** 0 means "not yet decided" — see bakeScaleNow(). */
let bakeScale = 0;
let cacheBytes = 0;
let useClock = 0;
let loading: Promise<void> | null = null;

function bakeScaleNow(): number {
  if (bakeScale === 0) {
    // The very first mark may be drawn on the boot frame, before the Viewport
    // has told us its laddered dpr. Guessing from the device is right for that
    // frame; the first invalidateMarkCache(dpr) corrects it for every frame
    // after, and re-bakes are cheap because there are at most a few buckets.
    bakeScale = Math.min(window.devicePixelRatio || 1, RENDER.maxDpr);
  }
  return bakeScale;
}

function bucketFor(size: number): number {
  for (let i = 0; i < BUCKETS.length; i++) {
    const b = BUCKETS[i]!;
    if (b >= size) return b;
  }
  return BUCKETS[BUCKETS.length - 1]!;
}

/**
 * The source to bake a key from: its own decoded PNG, or — for the two cuts that
 * ARE the full lockup — the inlined SVG. wordmarkBlue/wordmarkWhite deliberately
 * do NOT fall back to the SVG: the SVG is the whole plate, and substituting it
 * for a wordmark would put a blue box where a caller asked for lettering.
 */
function sourceFor(key: BrandKey): HTMLImageElement | null {
  const own = sources.get(key);
  if (own) return own;
  if (key === 'logo' || key === 'favicon') return svgImage;
  return null;
}

/** Never rejects. A failed decode leaves the next tier down permanently live. */
function decode(src: string): Promise<HTMLImageElement | null> {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * LRU eviction. Walks every bucket of every key — at most 5 x 11 entries, and
 * only when the cache is over its ceiling, so never on a normal frame.
 */
function evictIfNeeded(): void {
  while (cacheBytes > MAX_CACHE_BYTES) {
    let victimKey: BrandKey | null = null;
    let victimBucket = -1;
    let oldest = Infinity;
    let live = 0;

    for (const [key, buckets] of rasters) {
      for (const [bucket, entry] of buckets) {
        live++;
        if (entry.used < oldest) {
          oldest = entry.used;
          victimKey = key;
          victimBucket = bucket;
        }
      }
    }

    // NEVER evict the last raster standing. Dropping it would fall the whole
    // game back to the vector tier for a frame, which reads as a flicker in the
    // masthead — a visibly worse outcome than being a megabyte over budget.
    if (live <= 1 || victimKey === null) break;

    const buckets = rasters.get(victimKey)!;
    const victim = buckets.get(victimBucket);
    if (victim === undefined) break;
    cacheBytes -= victim.bytes;
    buckets.delete(victimBucket);
    if (buckets.size === 0) rasters.delete(victimKey);
  }
}

function bake(key: BrandKey, bucket: number): Baked | null {
  const img = sourceFor(key);
  if (!img) return null;

  const nw = img.naturalWidth || VB_W;
  const nh = img.naturalHeight || VB_H;
  const aspect = nw / nh;

  const scale = bakeScaleNow();
  const wRef = aspect >= 1 ? bucket : bucket * aspect;
  const hRef = aspect >= 1 ? bucket / aspect : bucket;
  const pxW = Math.max(1, Math.ceil(wRef * scale));
  const pxH = Math.max(1, Math.ceil(hRef * scale));

  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = pxH;
  const c = canvas.getContext('2d');
  if (!c) return null;
  c.drawImage(img, 0, 0, pxW, pxH);

  return { canvas, aspect, bytes: pxW * pxH * 4, used: ++useClock };
}

/** Allocation-free on a cache hit, which is every frame after the first. */
function rasterFor(key: BrandKey, longEdge: number): Baked | null {
  const bucket = bucketFor(longEdge);
  let buckets = rasters.get(key);
  if (buckets !== undefined) {
    const hit = buckets.get(bucket);
    if (hit !== undefined) {
      hit.used = ++useClock;
      return hit;
    }
  }

  const baked = bake(key, bucket);
  if (!baked) return null;

  if (buckets === undefined) {
    buckets = new Map<number, Baked>();
    rasters.set(key, buckets);
  }
  buckets.set(bucket, baked);
  cacheBytes += baked.bytes;
  evictIfNeeded();
  return baked;
}

// ─── Tier 0: the vector mark ────────────────────────────────────────────────

/**
 * Plate + ellipse. Two path ops, no wordmark.
 *
 * WHY THERE IS DELIBERATELY NO WORDMARK HERE, and why adding one would make this
 * strictly worse:
 *
 * This tier runs in exactly two situations. (a) A handful of boot frames, before
 * any image has decoded. (b) The tiled floor watermark, which is baked into the
 * static floor layer at WATERMARK_ALPHA.pattern. In BOTH, the letters would be
 * under about 6 reference units tall — roughly four CSS pixels on the phone this
 * ships to, i.e. below the height at which any letterform resolves at all.
 *
 * And they could not be faked even if they were legible: the IKEA wordmark is
 * CUSTOM LETTERING. No installed typeface matches it, so approximating it in
 * Noto Sans or Roboto would be drawing letters that are the wrong shape, in a
 * place where nobody can see they are letters. Wrong AND invisible.
 *
 * The plate-and-ellipse silhouette, meanwhile, is already unmistakably IKEA at
 * any size — it is the part of the mark that survives being four pixels tall.
 * So the silhouette alone is not a degraded version of the logo here. It is the
 * correct drawing for this size.
 */
function drawVectorMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number): void {
  const h = markHeight(w);
  const s = w / VB_W;

  // Plate: SQUARE CORNERS. fillRect, never roundRect.
  ctx.fillStyle = BRAND.colors.blue;
  ctx.fillRect(cx - w / 2, cy - h / 2, w, h);

  // Ellipse: inset by the anisotropic margin, so the plate reads through as the
  // "outline" it is mistaken for.
  ctx.fillStyle = BRAND.colors.yellow;
  ctx.beginPath();
  ctx.ellipse(cx, cy, EL_RX * s, EL_RY * s, 0, 0, TAU);
  ctx.fill();
}

// ─── Public draw calls ──────────────────────────────────────────────────────

/**
 * Draw the full mark centred on (cx, cy), `w` reference units wide.
 *
 * Returns TRUE if a baked raster tier (1 or 0.5) was blitted, FALSE if the
 * vector tier drew instead. Callers may ignore it; the boot scene uses it to
 * decide whether it is still worth waiting for a decode before the wipe.
 */
export function drawIkeaMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
): boolean {
  const baked = rasterFor('logo', w);
  if (baked !== null) {
    // dw/dh are mandatory. Without them drawImage uses the BACKING STORE size,
    // which is w * bakeScale, and the mark renders double on any 2x screen.
    const h = w / baked.aspect;
    ctx.drawImage(baked.canvas, cx - w / 2, cy - h / 2, w, h);
    return true;
  }
  drawVectorMark(ctx, cx, cy, w);
  return false;
}

/**
 * The wordmark alone — no plate, no ellipse. `light` selects the white cut, for
 * use on the blue masthead; otherwise the blue cut, for use on white.
 *
 * The fallback is tracked caps, NOT a hand-drawn approximation of the logotype.
 * At the sizes this is used (a masthead, a receipt footer) letterforms DO
 * resolve, so a wrong letterform would be visible — and wide-tracked caps in the
 * brand's own nominated stack is an honest echo rather than a bad forgery. The
 * blue is `blueWordmark`, matching the asset it stands in for.
 */
export function drawWordmark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  light: boolean,
): void {
  const key: BrandKey = light ? 'wordmarkWhite' : 'wordmarkBlue';
  const baked = rasterFor(key, w);
  if (baked !== null) {
    const h = w / baked.aspect;
    ctx.drawImage(baked.canvas, cx - w / 2, cy - h / 2, w, h);
    return;
  }
  // 4 glyphs at TRACKING.wider land within a hair of `w` at this size; maxWidth
  // squeezes away the remaining difference so the caller's box is honoured.
  drawTracked(
    ctx,
    BRAND.upper,
    cx,
    cy,
    w * 0.32,
    TRACKING.wider,
    light ? BRAND.colors.white : BRAND.colors.blueWordmark,
    'display',
    w,
  );
}

// ─── Loading and invalidation ───────────────────────────────────────────────

/**
 * Decode the inlined SVG and every brand PNG. NEVER REJECTS, never throws, and
 * is safe to call more than once — the work happens on the first call and later
 * callers await the same promise.
 *
 * The SVG is decoded FIRST and awaited alongside the PNGs rather than after
 * them, because it is the one source that cannot fail: if every PNG 404s, the
 * mark is still correct from the moment this resolves.
 */
export function loadBrandAssets(): Promise<void> {
  if (loading) return loading;

  const jobs: Promise<void>[] = [
    decode(MARK_SVG_URI).then((img) => {
      svgImage = img;
    }),
  ];
  for (let i = 0; i < KEYS.length; i++) {
    const key = KEYS[i]!;
    jobs.push(
      decode(BRAND.assets[key]).then((img) => {
        sources.set(key, img);
      }),
    );
  }

  loading = Promise.all(jobs).then(() => {
    // Anything baked from a lower tier during boot is now stale art rather than
    // stale pixels — drop it so the next frame bakes from the real asset.
    invalidateMarkCache();
  });
  return loading;
}

/** The decoded source for an asset key, or null if it never arrived. */
export function getBrandImage(key: BrandKey): HTMLImageElement | null {
  return sources.get(key) ?? null;
}

/**
 * Drop every baked raster. Pass the new device-pixel ratio when the quality
 * ladder steps or the window resizes: a raster baked at 3x and blitted at 1.5x
 * is wasted memory, and one baked at 1x and blitted at 3x is visibly soft.
 *
 * Called with no argument (boot, asset arrival) it keeps the current scale.
 */
export function invalidateMarkCache(dpr?: number): void {
  if (dpr !== undefined && dpr > 0) {
    const next = Math.min(Math.max(dpr, 0.5), RENDER.maxDpr * 1.5);
    if (Math.abs(next - bakeScale) < 0.01) {
      // Same scale: nothing to invalidate, and clearing would throw away a warm
      // cache on every resize event a rotation animation emits.
      return;
    }
    bakeScale = next;
  }
  rasters.clear();
  cacheBytes = 0;
}
