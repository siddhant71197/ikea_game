/**
 * ══════════════════════════════════════════════════════════════════════════
 *  THEME — the ONLY file permitted a colour literal, the brand name, or an
 *  IKEA product name. tools/check-brand.mjs fails the build otherwise.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The brief is "the entire game should feel as if it is made for IKEA". That is
 * not a property anyone maintains by remembering: seven screens get the logo and
 * the eighth quietly ships without it. So the build enforces it instead.
 *
 * EVERY VALUE BELOW IS A REAL SKAPA TOKEN, taken from ikea.com production CSS
 * and the shipped logo asset. Nothing here was eyeballed and nothing came from a
 * brand-colour aggregator — those publish #0051BA and #FFDA1A, which are the
 * PREVIOUS identity, and mixing the two generations is the most common way
 * branded work looks subtly wrong to someone who cannot say why.
 */

import type { ChaserArt, Department, PowerUpArt } from '../core/types';

// ─── Brand ──────────────────────────────────────────────────────────────────

export const BRAND = {
  name: 'IKEA',
  upper: 'IKEA',
  game: 'SHORTCUT',
  fullName: 'IKEA SHORTCUT',
  /** The whole game in four words. The receipt is the punchline to it. */
  tagline: 'You came for one thing.',
  url: 'IKEA.com',
  href: 'https://www.ikea.com',

  /**
   * SVG, not PNG, and deliberately so.
   *
   * The mark is vector artwork and it is 1.2KB — smaller than any raster of it
   * would be, sharp at every size, and free of the "which bucket do I ship"
   * question entirely. The siblings use PNG because their marks came from
   * raster sources; ours did not.
   *
   * The honest version of the alternative is worth stating, because it is the
   * thing someone will propose later: a PNG pipeline here would mean either a
   * rasterisation dependency (we have zero, and want zero) or five binaries
   * committed with no reproducible way to regenerate them. Neither is better
   * than shipping the source artwork.
   */
  assets: {
    logo: './brand/logo.svg',
    wordmarkBlue: './brand/wordmark-blue.svg',
    wordmarkWhite: './brand/wordmark-white.svg',
    square: './brand/mark-square.svg',
    favicon: './brand/favicon.svg',
  },

  colors: {
    blue: '#0058A3',
    yellow: '#FFDB00',
    /**
     * The wordmark INSIDE the shipped logo is #0058AB — EIGHT units off the
     * plate blue it sits on. That is a real quirk of the production asset, not
     * a mistake in this file. DO NOT normalise it to match `blue`: the inlined
     * SVG and the raster would then differ by a hair with no explanation
     * anywhere, and the logotest grid would show a mismatch nobody could trace.
     */
    blueWordmark: '#0058AB',
    /** IKEA Family. Its own blue, for the Family card power-up only. */
    familyBlue: '#007CC1',
    blueHover: '#004F93',
    bluePressed: '#003E72',

    // Neutral ramp. #111111, never #000000 — IKEA has no pure black anywhere,
    // and a true black beside #111111 reads as a hole. It is the single clearest
    // tell that a palette was guessed rather than sampled.
    white: '#FFFFFF',
    grey100: '#F5F5F5',
    grey200: '#DFDFDF',
    grey300: '#CCCCCC',
    grey500: '#929292',
    grey600: '#767676',
    grey700: '#484848',
    black: '#111111',

    // Semantic. Used for MEANING, never decoration.
    informative: '#0058A3',
    positive: '#0A8A00',
    caution: '#F26A2F',
    negative: '#E00751',

    /**
     * Commercial-message colours — the real price-tag set. THESE ARE THE ONLY
     * REDS IN THE GAME and they appear on PRICE TAGS ONLY: never on a timer,
     * never on a life, never on a failure state, never on a chaser. This game
     * is forgiving and brand-safe by construction, and "hazard = red" is the
     * reflex that would quietly undo that. check-brand.mjs asserts containment.
     */
    tagNew: '#CA5008',
    tagLowerPrice: '#CC0008',
    tagFamily: '#007CC1',
    tagBti: '#FFDB00',
    tagSustainability: '#37B886',

    // The 21 approved accents. Department tints come from HERE and nowhere
    // else — inventing a pastel is how a palette drifts.
    accBlueGrey: '#C1CFD4',
    accGrey: '#A3ACB0',
    accSky: '#8CDDFF',
    accCyan: '#0096D2',
    accTeal: '#005980',
    accLilac: '#D9ABFF',
    accPurple: '#6B3D99',
    accPink: '#FFA6DA',
    accMagenta: '#E52F7E',
    accPeach: '#FFAE66',
    accAmber: '#FFAA00',
    accOrange: '#F26A2F',
    accOlive: '#CCB100',
    accLime: '#C7D900',
    accGreen: '#7AB51D',
    accForest: '#508020',
    accMint: '#95E5BB',
    accJade: '#009985',
    accPine: '#006658',
    accSand: '#D7C7A2',
    accClay: '#C3B289',
  },
} as const;

/**
 * The localStorage key carries the brand name, so like every other brand string
 * it lives here. A re-skin that left the old brand in the save key is exactly
 * the leak the containment gate exists to catch.
 */
export const SAVE_KEY = 'ikea.shortcut.save.v1';

const C = BRAND.colors;

// ─── Geometry language ──────────────────────────────────────────────────────

/**
 * PILLS OR SQUARES. NOTHING BETWEEN.
 *
 * IKEA's buttons are `border-radius: 64px` — a flat 64, not 9999 — which clamps
 * to a true pill at every button height in this game. Everything else in the
 * system is 0: cards, product images, tiles, panels.
 *
 * An 8px or 12px rounded corner is the single fastest way to make a screen stop
 * looking like IKEA and start looking like a generic mobile game with a logo on
 * it. There is no RADIUS.card. If you want a rounded corner and it is not a
 * button, the answer is no.
 */
export const RADIUS = { square: 0, pill: 96 } as const;

/** 4px base grid, x1.5 into reference units. Never author a gap off this list. */
export const SPACE = { xs: 6, s: 12, m: 18, l: 24, xl: 36, xxl: 72 } as const;

/**
 * Elevation is BORDERS AND BACKGROUND STEPS, not shadows.
 *
 * IKEA's whole system contains exactly one shadow (0 4px 16px #0000001a) and
 * uses `inset 0 0 0 1px` for everything else. Our canvas bans shadowBlur
 * because it is the worst Canvas2D perf cliff on mid-tier Android. IKEA's
 * design system bans shadows because the brand is flat.
 *
 * THOSE TWO CONSTRAINTS AGREE, which almost never happens — so this is not a
 * compromise we are making, it is a freebie, and nobody should "improve" it
 * later. The one shadow in the entire build lives on the DOM #ad-frame, where
 * CSS box-shadow costs nothing.
 */
export const BORDER = { hairline: 1.5, hover: 3, selected: 3 } as const;

// ─── Type ───────────────────────────────────────────────────────────────────

/**
 * IKEA'S OWN STACK, verbatim from --ikea-font on ikea.com.
 *
 * We ship ZERO webfonts, so "Noto IKEA" never resolves — but "Noto Sans" and
 * "Roboto" are INSTALLED SYSTEM FACES on Android, which is the majority
 * platform. So on most devices this renders in a typeface IKEA themselves
 * nominate, not in a generic fallback we settled for. Writing the stack
 * verbatim rather than as a generic system list is what makes that true, and it
 * means that if the brand ever supplies Noto IKEA, switching it on is one
 * @font-face and zero other edits anywhere in the codebase.
 *
 * ONLY 400 AND 700 EXIST. There is no light, no medium, no black. Hierarchy is
 * carried by SIZE and TRACKING, which is what drawTracked() is for. Do not add
 * an 800: the browser will synthesise it, synthetic bold on Roboto is visibly
 * smeared, and it is the kind of wrongness that reads as cheap without being
 * nameable.
 */
const STACK =
  '"Noto IKEA", "Noto Sans", Roboto, "Open Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/**
 * The same stack for DOM surfaces (the ad banner). Exported so no other file
 * has to repeat a string containing the brand name — which the containment
 * gate would, correctly, reject.
 */
export const FONT_STACK_CSS = STACK;

/**
 * IKEA's entire shadow vocabulary, verbatim: one value, used once, on the DOM
 * ad frame. The canvas has none, because it may not have any. Kept here rather
 * than inline in index.html so the brand-sync marker there has a constant to
 * name and can be verified against it.
 */
export const SHADOW = {
  card: '0 4px 16px #0000001a',
} as const;

export const FONTS = {
  display: `700 __PXpx ${STACK}`,
  body: `400 __PXpx ${STACK}`,
  /** The receipt LEDGER only. The receipt's joke lines are set in `body`. */
  receipt: `400 __PXpx ${MONO}`,
} as const;

export function font(kind: keyof typeof FONTS, px: number): string {
  return FONTS[kind].replace('__PX', String(Math.round(px)));
}

/**
 * The Skapa mobile type scale, x1.5 into reference units (1280 ref maps onto
 * ~853 CSS px on a 390x844 phone). IKEA runs TIGHTER than typical web — their
 * body default is 14px, not 16 — and that tightness is part of the look. Do not
 * invent a size between these steps; the scale IS the hierarchy.
 */
export const TYPE = {
  displayM: 42,
  headingXl: 36,
  headingL: 30,
  headingM: 27,
  headingS: 24,
  bodyM: 21,
  labelS: 18,
  labelXs: 15,
} as const;

/**
 * Tracking as a fraction of size, applied glyph-by-glyph by drawTracked():
 * `letterSpacing` does not exist on the Android WebViews this ships to.
 *
 * With only two weights available, tracking does the work weight normally
 * would. `signage` is what makes a department name painted on a wall read as
 * wayfinding rather than as UI.
 */
export const TRACKING = { tight: 0.01, wide: 0.12, wider: 0.22, signage: 0.32 } as const;

// ─── Semantic UI colours ────────────────────────────────────────────────────
//
// Screens NEVER reference BRAND.colors. They reference these. That indirection
// is what makes the palette reviewable — everything below is named for the
// SURFACE it paints, not the hue it is — and it is what lets "warm up the
// closing-time dim" be one edit rather than a grep across seven scenes.

export const COLORS = {
  // App chrome. Everything outside the plan: the big blue box, literally.
  appBg: C.blue,
  masthead: C.blue,
  mastheadRule: C.bluePressed,
  mastheadText: C.white,

  // Surfaces. Three steps, and elevation is the STEP, not a shadow.
  surface: C.white,
  surfaceQuiet: C.grey100,
  surfaceSunken: C.grey200,
  border: C.grey200,
  borderStrong: C.black,
  borderSelected: C.blue,

  // Text.
  text: C.black,
  textSecondary: C.grey700,
  textTertiary: C.grey600,
  textPlaceholder: C.grey500,
  textInverse: C.white,
  textOnYellow: C.black,

  /**
   * HERO — yellow surface, #111111 text. THE ONE DEPARTURE FROM SKAPA.
   *
   * IKEA's digital system has no yellow button: primary is #111111, emphasised
   * is #0058A3. This is a PHYSICAL-STORE fantasy though — the player is pushing
   * a trolley past yellow signage, yellow price tags, yellow pencils and a
   * yellow logo on a blue building — and a game in that world whose only
   * interactive colour is near-black would feel like ikea.com in a costume.
   *
   * The discipline that makes it safe: #111111 on #FFDB00 is 14.6:1, ONE yellow
   * button per screen maximum, and blue-on-yellow (5.1:1, a full accessibility
   * grade worse, and absent from IKEA's own work) is banned outright.
   *
   * To go Skapa-pure if a brand reviewer asks: point btnHero at C.black and
   * btnHeroText at C.white. One token, whole game. That reversibility is why
   * this is a semantic token and not an inline colour.
   */
  btnHero: C.yellow,
  btnHeroText: C.black,
  btnHeroPressed: C.accOlive,
  btnPrimary: C.black,
  btnPrimaryText: C.white,
  btnPrimaryPressed: C.grey700,
  /** Skapa "emphasised" — the real Add to bag. Commerce actions only. */
  btnEmphasis: C.blue,
  btnEmphasisText: C.white,
  btnEmphasisPressed: C.bluePressed,
  btnSecondary: C.white,
  btnSecondaryBorder: C.black,
  btnSecondaryText: C.black,
  btnSecondaryPressed: C.grey100,
  btnDisabled: C.grey200,
  btnDisabledText: C.grey500,

  // The plan (the maze).
  floorShowroom: C.grey100,
  floorMarket: C.grey100,
  /** Self-Serve runs colder and harder. One neutral step down. */
  floorWarehouse: C.grey200,
  floorSeam: C.grey300,
  /** The apron between the plan and the screen edge: the building shell. */
  planApron: C.blue,
  planWall: C.bluePressed,
  /** Every room-set keyline is mix(dept.tint, planInk, 0.55). */
  planInk: C.black,
  wayfindArrow: C.yellow,
  wayfindPath: C.accOlive,
  aisleChip: C.yellow,
  aisleChipText: C.black,
  deptLabel: C.grey700,
  alcoveThreshold: C.yellow,
  alcoveFloor: C.white,
  alcoveSpent: C.grey300,
  racking: C.accGrey,
  rackingDark: C.grey500,
  rackingNumber: C.yellow,

  // Entities.
  trolleyBody: C.yellow,
  trolleyFrame: C.blue,
  trolleyLoad: C.white,
  trolleyLoadEdge: C.grey500,
  eyeWhite: C.white,
  eyePupil: C.blue,
  /**
   * GLIMMA tealight: cup, wax, flame. Three tokens for a 5-unit dot, because
   * this dot is eaten 200 times a run and its count is the receipt's punchline.
   */
  pelletCup: C.grey300,
  pelletWax: C.white,
  pelletFlame: C.yellow,
  /** FRAKTA — the real 71L bag is blue with YELLOW handles. */
  fraktaBody: C.blue,
  fraktaHandle: C.yellow,
  fraktaWeave: C.blueHover,
  /**
   * The four. All brand-safe: none of them is a hazard colour, because none of
   * them is a hazard — they are store phenomena, affectionately.
   */
  chaserRunaway: C.blue,
  chaserRunawayTrim: C.white,
  chaserRestock: C.accGrey,
  chaserRestockTrim: C.grey700,
  chaserQueue: C.accSand,
  chaserQueueTrim: C.grey700,
  chaserSign: C.yellow,
  chaserSignTrim: C.black,
  /** Frightened = a FRAKTA bag, handles and all. */
  chaserScared: C.blue,
  chaserScaredTrim: C.yellow,
  chaserScaredFlash: C.white,
  chaserScaredFlashTrim: C.blue,
  chaserEaten: C.white,
  /** A real price tag on an alcove item. The only red surface in the game. */
  priceTag: C.yellow,
  priceTagText: C.black,
  priceTagFlash: C.tagLowerPrice,
  priceTagFlashText: C.white,

  // HUD.
  hudCard: C.white,
  hudCardQuiet: C.grey100,
  listChipPending: C.white,
  listChipPendingBorder: C.grey300,
  listChipDone: C.yellow,
  listChipDoneText: C.black,
  listChipText: C.black,
  listChipMeta: C.grey600,
  /**
   * Cart weight fills yellow and DEEPENS to olive. It never goes red, because
   * a full cart is not a failure — it is the entire joke.
   */
  weightTrack: C.grey200,
  weightFill: C.yellow,
  weightFillHeavy: C.accOlive,
  weightTick: C.grey500,
  /** Closing clock goes amber under a minute. Never red. */
  clockFace: C.blue,
  clockUrgent: C.caution,
  lifeFull: C.yellow,
  lifeSpent: C.grey200,
  powerRing: C.blue,
  powerRingTrack: C.grey200,

  // D-pad.
  dpadPlate: C.bluePressed,
  dpadPad: C.blue,
  dpadPadPressed: C.blueHover,
  dpadChevron: C.yellow,
  dpadHub: C.white,

  // State overlays.
  closingDim: C.bluePressed,
  scrimSolid: C.black,
  /** Scene wipe. IKEA yellow — a wipe is a brand beat, not a fade. */
  wipe: C.yellow,

  // Receipt.
  receiptPaper: C.white,
  receiptInk: C.black,
  receiptDim: C.grey600,
  /**
   * The joke block sits on yellow so the eye reads it BEFORE the ledger. That
   * reading order is the entire screen.
   */
  receiptHighlight: C.yellow,
  receiptRule: C.grey300,
  receiptStampWin: C.yellow,
  receiptStampWinText: C.black,
  receiptStampClose: C.blue,
  receiptStampCloseText: C.white,
  receiptBarcode: C.black,
} as const;

/**
 * Brand marks painted UNDER the plan never exceed this. Above ~0.12 a watermark
 * stops being texture and starts being an object: the eye tries to resolve it,
 * corridor contrast measurably drops, and the game gets harder for a reason no
 * player can see or fix. That is the one thing branding must not cost.
 *
 * Here the watermark has a second justification — it bakes into the static
 * floor layer, so it is literally a floor graphic in a shop, and costs zero per
 * frame.
 */
export const WATERMARK_ALPHA = { pattern: 0.035, hero: 0.075, max: 0.12 } as const;

/** Baked alpha for the wayfinding chevrons; flashed on a refused entry. */
export const ARROW_ALPHA = { base: 0.3, flash: 0.75 } as const;

// ─── Departments ────────────────────────────────────────────────────────────

/**
 * The REAL sub-department names from IKEA's own store-guide page.
 *
 * Tints come from the 21 approved accents and nowhere else. Every one chosen is
 * at the LIGHT end of that palette, because a room-set block has to carry
 * #111111 plan linework AND must not out-shout the yellow player — the player
 * is the only fully-saturated moving thing on the plan and that has to stay
 * true. The keyline is DERIVED, mix(tint, planInk, 0.55), never stored: one
 * derived line per tint is one fewer thing that can drift.
 *
 * If playtesting shows the walls competing, mix every tint 25% toward
 * COLORS.floorShowroom. One line, whole floor.
 */
export const DEPARTMENTS: readonly Department[] = [
  { id: 'living', name: 'Living room', short: 'LIVING ROOM', floor: 0, tint: C.accSand, glyph: 'sofa' },
  { id: 'lrstorage', name: 'Living room storage', short: 'LR STORAGE', floor: 0, tint: C.accClay, glyph: 'shelf' },
  { id: 'workspace', name: 'Workspaces', short: 'WORKSPACES', floor: 0, tint: C.accBlueGrey, glyph: 'desk' },
  { id: 'kitchen', name: 'Kitchen', short: 'KITCHEN', floor: 0, tint: C.accMint, glyph: 'counter' },
  { id: 'dining', name: 'Dining', short: 'DINING', floor: 0, tint: C.accPeach, glyph: 'table' },
  { id: 'bedroom', name: 'Bedroom', short: 'BEDROOM', floor: 0, tint: C.accLilac, glyph: 'bed' },
  { id: 'children', name: "Children's", short: 'CHILDREN', floor: 0, tint: C.accPink, glyph: 'cot' },
  { id: 'tableware', name: 'Tableware', short: 'TABLEWARE', floor: 1, tint: C.accSky, glyph: 'plate' },
  { id: 'cookware', name: 'Cookware', short: 'COOKWARE', floor: 1, tint: C.accGrey, glyph: 'pan' },
  { id: 'textiles', name: 'Textiles', short: 'TEXTILES', floor: 1, tint: C.accPink, glyph: 'fabric' },
  { id: 'bedtex', name: 'Bed textiles', short: 'BED TEXTILES', floor: 1, tint: C.accLilac, glyph: 'duvet' },
  { id: 'rugs', name: 'Rugs', short: 'RUGS', floor: 1, tint: C.accSand, glyph: 'rug' },
  { id: 'bathroom', name: 'Bathroom', short: 'BATHROOM', floor: 1, tint: C.accBlueGrey, glyph: 'basin' },
  { id: 'organise', name: 'Home organisation', short: 'ORGANISATION', floor: 1, tint: C.accMint, glyph: 'box' },
  { id: 'lighting', name: 'Lighting', short: 'LIGHTING', floor: 1, tint: C.accPeach, glyph: 'lamp' },
  { id: 'decor', name: 'Decoration', short: 'DECORATION', floor: 1, tint: C.accClay, glyph: 'frame' },
] as const;

/**
 * THE FOUR. One chassis, four fills, four chest glyphs.
 *
 * The temptation is four bespoke silhouettes. Resist it. Pac-Man's ghosts are
 * legible in peripheral vision because they share ONE outline: the player
 * answers "is that a chaser?" before they answer "which one?", and the first
 * read is the one that keeps them alive. At a 26-CSS-pixel cell, four different
 * shapes cost that read entirely to buy a detail nobody looks at twice. So the
 * personality lives in the NAME and the BEHAVIOUR, which is where affection
 * survives being three pixels wide.
 *
 * All four are store PHENOMENA, not people — and deliberately none of them is
 * an object that is also a power-up, so the player never has to learn that the
 * same thing is sometimes a reward and sometimes a threat.
 */
export const CHASERS: readonly ChaserArt[] = [
  {
    id: 'runaway',
    name: 'The Runaway Trolley',
    blurb: 'Four swivel castors. One opinion.',
    body: COLORS.chaserRunaway,
    trim: COLORS.chaserRunawayTrim,
    glyph: 'basket',
  },
  {
    id: 'restock',
    name: 'The Restocking Cart',
    blurb: 'Working ahead of you down the aisle.',
    body: COLORS.chaserRestock,
    trim: COLORS.chaserRestockTrim,
    glyph: 'crate',
  },
  {
    id: 'queue',
    name: 'The Queue',
    blurb: 'It has grown. It is exploring.',
    body: COLORS.chaserQueue,
    trim: COLORS.chaserQueueTrim,
    glyph: 'queue',
  },
  {
    id: 'sign',
    name: 'The Shortcut Sign',
    blurb: 'Points the wrong way. Confidently.',
    body: COLORS.chaserSign,
    trim: COLORS.chaserSignTrim,
    glyph: 'arrow',
  },
] as const;

/**
 * THE ONE POWER-UP. Eight of these used to live here; a game with one maze and
 * one rule set needs exactly one, and it is the real 71L blue bag.
 *
 * check-brand.mjs asserts this export exists — POWERUPS is part of the brand
 * surface, because the power-up is a real object you can pick up in a real
 * IKEA, and that is a brand fact rather than a gameplay one.
 */
export const POWERUPS: readonly PowerUpArt[] = [
  { id: 'frakta', name: 'FRAKTA', label: '71L blue bag', blurb: 'They keep their distance.' },
] as const;

/**
 * The named products, all real.
 *
 * `absurd` (0-9) orders the receipt's punchline; `thing` is how the receipt says
 * it in plain words. Å Ä Ö are used freely — the system stack renders them, and
 * stripping the diacritics would be the most visible possible failure of nerve
 * in this whole file.
 */
export const PRODUCTS = [
  { id: 'tertial', name: 'TERTIAL', thing: 'a lamp', dept: 'workspace', price: 999, absurd: 0 },
  { id: 'ranarp', name: 'RANARP', thing: 'a work lamp', dept: 'lighting', price: 3500, absurd: 1 },
  { id: 'lack', name: 'LACK', thing: 'a side table', dept: 'living', price: 1299, absurd: 2 },
  { id: 'adde', name: 'ADDE', thing: 'two chairs', dept: 'dining', price: 1800, absurd: 3 },
  { id: 'gurli', name: 'GURLI', thing: 'a cushion cover', dept: 'textiles', price: 499, absurd: 4 },
  { id: 'billy', name: 'BILLY', thing: 'a bookcase', dept: 'lrstorage', price: 5999, absurd: 4 },
  { id: 'kallax', name: 'KALLAX', thing: 'a shelf unit', dept: 'lrstorage', price: 6999, absurd: 4 },
  { id: 'korken', name: 'KORKEN', thing: 'four jars', dept: 'tableware', price: 599, absurd: 5 },
  { id: 'poang', name: 'POÄNG', thing: 'an armchair', dept: 'living', price: 9900, absurd: 5 },
  { id: 'skubb', name: 'SKUBB', thing: 'six storage boxes', dept: 'organise', price: 1200, absurd: 6 },
  { id: 'malm', name: 'MALM', thing: 'a bed frame', dept: 'bedroom', price: 19900, absurd: 6 },
  { id: 'hemnes', name: 'HEMNES', thing: 'a chest of drawers', dept: 'bedroom', price: 17900, absurd: 6 },
  { id: 'fejka', name: 'FEJKA', thing: 'a plant', dept: 'decor', price: 799, absurd: 7 },
  { id: 'strandmon', name: 'STRANDMON', thing: 'a wing chair', dept: 'living', price: 22900, absurd: 7 },
  { id: 'kanelbulle', name: 'KANELBULLE', thing: 'a cinnamon bun', dept: 'kitchen', price: 150, absurd: 7 },
  { id: 'blahaj', name: 'BLÅHAJ', thing: 'a shark', dept: 'children', price: 2499, absurd: 8 },
  { id: 'lingonsylt', name: 'LINGONSYLT', thing: 'lingonberry jam', dept: 'kitchen', price: 299, absurd: 8 },
  { id: 'glimma', name: 'GLIMMA', thing: 'tealights', dept: 'decor', price: 399, absurd: 9 },
  { id: 'huvudroll', name: 'HUVUDROLL', thing: 'frozen meatballs', dept: 'kitchen', price: 1200, absurd: 9 },
] as const;

/**
 * THE MARK ITSELF, verbatim from the shipped ikea.com asset.
 *
 * It lives here because it is brand artwork and this is where brand artwork
 * lives — the same rule that puts the colours and the product names here. It is
 * ~1.2KB, which is why the renderer can inline it as a data URI and never touch
 * the network for the logo at all: an asset that cannot fail to load cannot
 * leave a frame without a mark on it.
 *
 * Kept as ONE opaque string rather than assembled from the tokens above, on
 * purpose. This is a faithful copy of a file somebody else ships; templating
 * `blue` and `yellow` into it would mean a re-skin silently produces something
 * that is no longer the mark, which is the one edit this file must not make
 * easy. Note the wordmark path is #0058ab, not #0058a3 — see `blueWordmark`.
 */
export const MARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="98.36" height="40" viewBox="0 0 98.36 40">' +
  '<path fill="#0058a3" d="M98.36 40H0V0h98.36v40Z"/>' +
  '<path fill="#ffdb00" d="M1.92 20c0 9.66 19.81 17.67 47.26 17.67S96.44 29.66 96.44 20 76.63 2.33 49.18 2.33 1.92 10.34 1.92 20Z"/>' +
  '<path fill="#0058ab" d="M46.39 25.67c.29.43.63.83 1.04 1.25H36.79c0-.42-.4-1.28-.86-1.96l-2.9-4.38v5.09c0 .42 0 .83.21 1.25h-8.87c.21-.42.21-.83.21-1.25v-12.1c0-.42 0-.83-.21-1.25h8.87c-.21.42-.21.83-.21 1.25v5.28s2.84-3.68 3.48-4.55c.49-.66 1.11-1.57 1.11-1.98h9.24c-.64.42-1.34 1.19-1.92 1.89l-3.39 4.13 4.82 7.33Zm2.79-12.1v12.1c0 .42 0 .83-.21 1.25h17.11v-4.05c-.42.21-.83.21-1.25.21h-7.2v-1.92h6.92v-3.07h-6.92v-1.92h7.2c.42 0 .83 0 1.25.2v-4.05H48.97c.21.42.21.83.21 1.25Zm40.63 12.09c.16.42.32.84.69 1.26h-9.28c.05-.42-.12-.83-.28-1.25l-.33-.84-.08-.22h-5.34l-.08.22-.3.84c-.15.42-.3.83-.24 1.25h-7.32c.36-.42.51-.83.66-1.25l4.39-12.1c.15-.42.3-.83.25-1.25h12.36c-.11.42.11.83.27 1.25l4.63 12.09Zm-10.47-4.12-1.29-3.38a9.4 9.4 0 0 1-.29-.96s-.1.54-.25.96l-1.23 3.38h3.05Zm-59.15-9.22h-9.64c.21.42.21.83.21 1.25v12.1c0 .42 0 .83-.21 1.25h9.64c-.21-.42-.21-.83-.21-1.25v-12.1c0-.42 0-.83.21-1.25Zm66.64 1.15c0-1.12.81-1.92 1.92-1.92s1.92.81 1.92 1.92-.81 1.92-1.92 1.92-1.92-.81-1.92-1.92Z"/>' +
  '</svg>';

/** Prices always end .99 or .00. That is itself an IKEA signal. */
export const CURRENCY = { symbol: '£', decimals: 2 } as const;

// ─── Copy ───────────────────────────────────────────────────────────────────
//
// Every string in the game. IKEA's voice is plain, warm, faintly amused, and
// never talks down. There is NO SHAMING COPY in this block: you do not "fail",
// you "run out of store". You are not "greedy", you "found some things".

export const COPY = {
  bootLine: 'Opening the doors…',

  splashTitle: BRAND.game,
  splashSub: BRAND.tagline,
  splashEyebrow: 'ONE STORE. FIFTEEN VISITS.',
  splashCta: 'START SHOPPING',
  splashHowTo: 'HOW IT WORKS',
  splashBest: 'BEST HAUL',
  splashBestEmpty: 'No haul yet',
  splashFooter: BRAND.url,

  howTitle: 'HOW IT WORKS',
  howSub: 'Four things to know. It is a big store.',
  howSteps: [
    { n: '1', cap: 'DRAG THE KNOB. FOUR WAYS.' },
    { n: '2', cap: 'CLEAR EVERY TEALIGHT.' },
    { n: '3', cap: 'FOUR OF THESE ARE ALSO SHOPPING.' },
    { n: '4', cap: 'THE BLUE BAG TURNS THE TABLES.' },
  ] as const,
  howNote: 'Fifteen visits, three lives. Nobody leaves with just the one thing.',
  howCta: 'START SHOPPING',
  howBack: 'BACK',

  hudPoints: 'POINTS',
  hudPause: 'PAUSE',
  hudLevel: 'LEVEL',
  hudScore: 'SCORE',
  hudHigh: 'HIGH',
  hudBonus: 'BONUS',
  /** The dot counter: how much of the store is left. */
  hudDots: 'TEALIGHTS',

  // The level page.
  levelsTitle: 'FIFTEEN VISITS',
  levelsSub: 'One store. It gets busier.',
  levelsLocked: 'LOCKED',
  levelsBack: 'BACK',
  levelsPlay: 'NEXT',
  bandEasy: 'BROWSING',
  bandMid: 'BUSY',
  bandHard: 'CLOSING TIME',
  splashLevels: 'CHOOSE A VISIT',

  toastGotItem: 'Got it. Nice.',
  toastFrakta: 'Blue bag. They will keep their distance.',
  /** A life is gone. Nobody is being told off. */
  toastLifeLost: 'That one got away from you.',
  lastLifeLine: 'That is the trolley for today.',

  pauseTitle: 'TAKING A MOMENT',
  pauseResume: 'KEEP SHOPPING',
  pauseHowTo: 'HOW IT WORKS',
  pauseQuit: 'LEAVE THE STORE',
  /** Which thumb the stick sits under. */
  pauseHand: 'THUMB',
  handLeft: 'LEFT',
  handRight: 'RIGHT',

  floorDoneTitle: 'LEVEL CLEARED',
  floorDoneSub: 'Take the shortcut.',
  floorDoneStat: ['TEALIGHTS', 'CAUGHT', 'SCORE'] as const,

  receiptStoreLine: 'IKEA · STORE 042 · CHECKOUT 7',
  receiptCameFor: 'You came for:',
  receiptLeftWith: 'You left with:',
  receiptTimeLabel: 'TIME IN STORE',
  receiptTimeNote: '* Store time runs at IKEA speed.',
  receiptTimeCapped: '* We are legally required to stop counting.',
  receiptTealights: 'GLIMMA tealights',
  receiptTealightAside: '  (you will use them)',
  receiptFree: 'FREE',
  receiptSubtotal: 'SUBTOTAL',
  receiptFamily: 'IKEA FAMILY POINTS',
  receiptTotal: 'TOTAL',
  receiptRounding: 'ROUNDING',
  receiptStampWin: 'CHECKED OUT',
  receiptStampClose: 'STORE CLOSED',
  receiptThanks: 'Thank you. See you next weekend.',
  receiptFooter: BRAND.url,
  receiptHome: 'HOME',
  receiptAgain: 'SHOP AGAIN',
  receiptShop: 'SHOP THE LOOK',
  receiptAnd: 'and',
  receiptNothing: 'nothing, somehow',

  a11yCanvas:
    'IKEA Shortcut. Steer a shopping trolley through an IKEA store, collect your list, and reach the checkouts before closing.',
} as const;

// ─── Ad slot ────────────────────────────────────────────────────────────────

/**
 * A 320x50 mobile banner as a DOM overlay, deliberately NOT canvas-drawn: a
 * live tag (GPT / AdSense / IMA) renders its own iframe and cannot paint into a
 * 2D context, so canvas art would be thrown away the day real demand is wired
 * in. Building it as DOM now makes the integration point already correct.
 *
 * The house creative IS THE IKEA BRAND BAR: solid blue field, the square mark,
 * one short line, a yellow pill. It is the same object as the play masthead at
 * banner height — which is why it does not read as an ad interrupting an IKEA
 * game, it reads as part of the store.
 *
 * bgAccent === bg because adSlot.ts builds a linear-gradient from the pair and
 * IKEA HAS NO GRADIENTS. Making them equal flattens it without forking the file
 * we share with the sibling games.
 */
export const AD = {
  enabled: true,
  width: 320,
  height: 50,
  maxWidth: 468,

  label: 'AD',
  labelColor: 'rgba(255, 255, 255, 0.45)',

  houseCreative: {
    headline: 'SHOP THE LOOK',
    subline: 'Everything in your cart. In real life.',
    cta: 'SHOP NOW',
    href: BRAND.href,
    bg: C.blue,
    bgAccent: C.blue,
    headlineColor: C.white,
    sublineColor: 'rgba(255, 255, 255, 0.82)',
    /** Yellow surface, #111111 text. 14.6:1. Never blue-on-yellow. */
    ctaBg: C.yellow,
    ctaText: C.black,
    logo: BRAND.assets.square,
  },
} as const;
