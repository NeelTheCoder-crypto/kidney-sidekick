/**
 * RestaurantNutritionProvider
 *
 * Fetches official nutrition data from the public Google Sheets restaurant DB
 * using the gviz JSON endpoint (no API key required for public sheets).
 *
 * Data layout: the spreadsheet has ONE TAB PER RESTAURANT CHAIN, each identified
 * by a numeric GID (e.g. gid=1610936027 → Taco Bell tab with 132 rows).
 * The gviz API silently ignores an invalid `sheet=TabName` parameter and returns
 * the first tab — so we MUST use `?gid=<number>` to reach the correct tab.
 *
 * Each chain's tab is fetched independently and cached for 60 minutes.
 */
import { logger } from "./logger";
import { inferRestaurantMenuItem } from "./ai";

export type NutritionSource =
  | "Official Restaurant Database"
  | "Official + AI Estimated Nutrients"
  | "AI Estimated";

export interface RestaurantNutritionResult {
  found: true;
  restaurant: string;
  menu_item: string;
  serving_size?: string | null;
  ingredients?: string | null;
  allergens?: string | null;
  calories?: number | null;
  protein_g?: number | null;
  carbohydrates_g?: number | null;
  fat_g?: number | null;
  sodium_mg?: number | null;
  potassium_mg?: number | null;
  phosphorus_mg?: number | null;
  fluid_ml?: number | null;
  nutrition_source: "Official Restaurant Database" | "Official + AI Estimated Nutrients";
  estimated_fields: string[];
  /** Single source of truth for data origin — set once here, read everywhere else */
  data_source: "sheet" | "sheet+ai";
}

export interface RestaurantNutritionNotFound {
  found: false;
  candidates?: string[];
}

export type RestaurantNutritionLookup = RestaurantNutritionResult | RestaurantNutritionNotFound;

// ─── Sheet registry ────────────────────────────────────────────────────────────

const SPREADSHEET_ID = "1gTQ0Dn3_Mrp6j1OqseLogoqRFl0_ZrA_F4JSK6Wvnvg";

/**
 * Numeric GID for each restaurant chain's tab in the spreadsheet.
 *
 * The gviz API silently falls back to the first tab when given an invalid
 * `sheet=Name` parameter. The only reliable way to reach a specific tab is
 * `?gid=<number>`.  These GIDs were confirmed by fetching the spreadsheet HTML
 * and probing each GID — DO NOT change them without re-verifying against the
 * live sheet.
 *
 * GID     | Restaurant   | Rows (as of confirmation)
 * --------+--------------+--------------------------
 * 2108602743 | McDonald's  | 343
 * 1530826361 | Subway      | 239
 * 1969148883 | Starbucks   | 1,097
 * 1403839902 | Shake Shack | 223
 * 1739520168 | Bojangles   | 149
 * 1721403605 | Chick-fil-A | 68
 * 1610936027 | Taco Bell   | 132
 *  732716810 | Chipotle    | 133
 */
const RESTAURANT_GID_MAP: Record<string, string> = {
  "McDonald's":  "2108602743",
  "Subway":      "1530826361",
  "Starbucks":   "1969148883",
  "Shake Shack": "1403839902",
  "Bojangles":   "1739520168",
  "Chick-fil-A": "1721403605",
  "Taco Bell":   "1610936027",
  "Chipotle":    "732716810",
};

/**
 * Map of user-facing name alias → canonical name (key in RESTAURANT_GID_MAP).
 *
 * Aliases cover common misspellings, apostrophe variants, and spacing differences.
 * The canonical name must exactly match a key in RESTAURANT_GID_MAP.
 */
const RESTAURANT_ALIAS_MAP: Record<string, string> = {
  // McDonald's
  "mcdonald's":              "McDonald's",
  "mcdonalds":               "McDonald's",
  "mc donalds":              "McDonald's",
  // Chick-fil-A
  "chick-fil-a":             "Chick-fil-A",
  "chickfila":               "Chick-fil-A",
  "chick fil a":             "Chick-fil-A",
  // Bojangles
  "bojangles":               "Bojangles",
  "bojangles'":              "Bojangles",
  // Chipotle
  "chipotle":                "Chipotle",
  "chipotle mexican grill":  "Chipotle",
  // Subway
  "subway":                  "Subway",
  // Taco Bell
  "taco bell":               "Taco Bell",
  "tacobell":                "Taco Bell",
  // Shake Shack
  "shake shack":             "Shake Shack",
  "shakeshack":              "Shake Shack",
  // Starbucks
  "starbucks":               "Starbucks",
};

// ─── In-memory cache ───────────────────────────────────────────────────────────

interface CacheEntry {
  rows: NutrientRow[];
  fetchedAt: number;
}

interface NutrientRow {
  restaurant: string;
  category: string;
  menu_item: string;
  serving_size: string;
  calories: number | null;
  protein_g: number | null;
  carbohydrates_g: number | null;
  fat_g: number | null;
  saturated_fat_g: number | null;
  trans_fat_g: number | null;
  cholesterol_mg: number | null;
  sodium_mg: number | null;
  potassium_mg: number | null;
  phosphorus_mg: number | null;
  fiber_g: number | null;
  sugar_g: number | null;
  added_sugar_g: string; // can be "<1g" or a number
  fluid_ml: number | null;
  caffeine_mg: number | null;
  allergens: string;
  ingredients: string;
  // Columns the spreadsheet itself may provide (optional — not all sheets have them)
  sheet_nutrition_source: string | undefined;
  sheet_estimated_fields: string | undefined;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 60 minutes

/** Per-restaurant cache keyed by canonical restaurant name. */
const restaurantCache = new Map<string, CacheEntry>();

/** Clear all per-restaurant caches. Intended for use in tests only. */
export function clearSheetCache(): void {
  restaurantCache.clear();
}

// ─── String normalization helpers ──────────────────────────────────────────────

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Words stripped before matching menu-item names.
 * These appear across many items and don't help identify which item the user
 * means (e.g. drink sizes, order modifiers, articles).
 */
const MENU_NOISE_WORDS = new Set([
  // coffee/drink sizes
  // generic size words
  // order modifiers
  "no", "without", "extra", "add",
  // articles and connectors
  "with", "the", "a", "an", "and",
]);

/** Tokenize for menu-item matching: normalize + strip noise words. */
function tokenizeForMatch(s: string): string[] {
  return normalize(s).replace(/\bbigmac\b/g, "big mac").replace(/\bmc chicken\b/g, "mcchicken")
    .split(" ")
    .filter((w) => w.length > 1 && !MENU_NOISE_WORDS.has(w));
}

// Pre-normalize all alias map keys once at module load so the lookup always
// compares normalized strings to normalized strings. Without this, apostrophes
// and hyphens in user input (e.g. "McDonald's" → "mcdonald s") would never
// match map keys written before normalization was applied.
const NORMALIZED_ALIAS_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(RESTAURANT_ALIAS_MAP).map(([k, v]) => [normalize(k), v])
);

/**
 * Resolve user-supplied restaurant name to the canonical name used as the key
 * in RESTAURANT_GID_MAP.  Returns null for unrecognized chains.
 */
function resolveRestaurantName(restaurantName: string): string | null {
  const norm = normalize(restaurantName);
  return NORMALIZED_ALIAS_MAP[norm] ?? null;
}

/**
 * Score how well `candidate` matches `query` (0–1).
 *
 * Three-tier approach:
 * 1. Exact normalized match → 1.0
 * 2. All query tokens found in candidate (user typed a subset of the item name,
 *    e.g. "Strawberry Frappuccino" → "Strawberry Cream Frappuccino Blended
 *    Beverage") → 0.65–0.90 scaled by token-coverage.
 * 3. Partial overlap → F1 score (harmonic mean of precision and recall).
 *    Unlike the old matched/max-length, F1 does not unfairly penalize short
 *    queries against long candidate names.
 */
export function matchScore(query: string, candidate: string): number {
  const qNorm = normalize(query);
  const cNorm = normalize(candidate);

  // Tier 1: exact match after basic normalization
  if (qNorm === cNorm) return 1.0;

  const aliases: Record<string, string> = { hamburger: "burger", cheeseburgers: "cheeseburger", sm: "small", xl: "large", frap: "frappuccino", frappe: "frappuccino", nuggets: "nugget", sandwiches: "sandwich" };
  const tokens = (value: string) => tokenizeForMatch(value).map((word) => aliases[word] ?? word);
  const qTokens = tokens(query);
  const cTokens = tokens(candidate);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;
  const importantOptions = new Set(["small", "medium", "large", "tall", "grande", "venti", "grilled", "crispy", "breaded", "spicy", "decaf", "iced", "hot"]);
  if (qTokens.some((token) => importantOptions.has(token) && !cTokens.includes(token))) return 0;

  const cSet = new Set(cTokens);
  const matched = qTokens.filter((t) => cSet.has(t) || cTokens.some((candidateToken) =>
    t.length >= 4 && candidateToken.length >= 4 && editDistance(t, candidateToken) <= (t.length >= 7 ? 2 : 1)
  )).length;
  if (matched === 0) return 0;

  // Tier 2: all query tokens appear in the candidate (query is a subset)
  if (matched === qTokens.length && qTokens.length >= 2) {
    // Scale by coverage so "Chicken" vs "Grilled Chicken Deluxe" scores lower
    // than "Chicken Sandwich" vs "Crispy Chicken Sandwich".
    const coverage = qTokens.length / cTokens.length; // approaches 1.0 as lengths converge
    return 0.65 + 0.25 * coverage; // range: 0.65–0.90
  }

  // Tier 3: partial overlap → F1 (balanced precision × recall)
  const recall    = matched / qTokens.length;
  const precision = matched / cTokens.length;
  return (2 * recall * precision) / (recall + precision);
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length]!;
}

// ─── gviz fetch & parse ────────────────────────────────────────────────────────

// Explicit map from the spreadsheet's actual column labels → internal field names.
// The spreadsheet uses human-readable headers like "Calories (kcal)" and "Sodium (mg)"
// which a generic label-normalization pass cannot resolve correctly.
const COLUMN_LABEL_MAP: Record<string, string> = {
  "restaurant":            "restaurant",
  "category":              "category",
  "menu item":             "menu_item",
  "serving size":          "serving_size",
  "calories (kcal)":       "calories",
  "protein (g)":           "protein_g",
  "carbohydrates (g)":     "carbohydrates_g",
  "fat (g)":               "fat_g",
  "saturated fat (g)":     "saturated_fat_g",
  "trans fat (g)":         "trans_fat_g",
  "cholesterol (mg)":      "cholesterol_mg",
  "sodium (mg)":           "sodium_mg",
  "potassium (mg)":        "potassium_mg",
  "phosphorus (mg)":       "phosphorus_mg",
  "fiber (g)":             "fiber_g",
  "sugar (g)":             "sugar_g",
  "added sugar (g)":       "added_sugar_g",
  "fluid amount (ml)":     "fluid_ml",
  "caffeine (mg)":         "caffeine_mg",
  "allergens":             "allergens",
  "ingredients":           "ingredients",
  "nutrition source":      "sheet_nutrition_source",
  "estimated fields":      "sheet_estimated_fields",
};

/**
 * Fetch and parse all rows from a specific spreadsheet tab identified by GID.
 * The gviz response is JS-wrapped (not pure JSON) — strip the callback before parsing.
 */
async function fetchRestaurantRows(gid: string): Promise<NutrientRow[]> {
  const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&gid=${gid}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new Error(`gviz fetch failed: ${resp.status}`);

  const text = await resp.text();

  // The gviz response is not pure JSON — it's wrapped: google.visualization.Query.setResponse({...});
  const match = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?\s*$/);
  if (!match) throw new Error("Unexpected gviz response format");

  const payload = JSON.parse(match[1]) as {
    table: {
      cols: Array<{ label: string; type: string }>;
      rows: Array<{ c: Array<{ v: unknown } | null> }>;
    };
  };

  const { cols, rows } = payload.table;

  // Build column index map: internal field name → column index.
  // Some tabs (e.g. Chipotle) have malformed labels where the header cell
  // contains extra text appended to the real label (e.g. "Menu Item Burrito
  // Burrito Bowl Salad Tacos").  We first try an exact match, then fall back
  // to a prefix match (sorted longest-key-first to avoid short keys stealing
  // matches that belong to longer keys like "added sugar (g)" vs "sugar (g)").
  const sortedKeys = Object.keys(COLUMN_LABEL_MAP).sort((a, b) => b.length - a.length);
  const colIndex: Record<string, number> = {};
  cols.forEach((c, i) => {
    const labelLower = c.label.toLowerCase().trim();
    // Exact match first
    const exact = COLUMN_LABEL_MAP[labelLower];
    if (exact) { colIndex[exact] = i; return; }
    // Prefix match fallback — handles labels that have extra text appended
    for (const key of sortedKeys) {
      if (labelLower.startsWith(key) && !colIndex[COLUMN_LABEL_MAP[key]]) {
        colIndex[COLUMN_LABEL_MAP[key]] = i;
        break;
      }
    }
  });

  const getStr = (row: typeof rows[0], key: string): string => {
    const idx = colIndex[key];
    if (idx === undefined) return "";
    const cell = row.c[idx];
    return cell?.v != null ? String(cell.v) : "";
  };

  const getNum = (row: typeof rows[0], key: string): number | null => {
    const idx = colIndex[key];
    if (idx === undefined) return null;
    const cell = row.c[idx];
    if (cell?.v == null) return null;
    const n = parseFloat(String(cell.v));
    return isNaN(n) ? null : n;
  };

  return rows
    .filter((row) => row.c.some((c) => c?.v != null))
    .map((row) => ({
      restaurant:             getStr(row, "restaurant"),
      category:               getStr(row, "category"),
      menu_item:              getStr(row, "menu_item"),
      serving_size:           getStr(row, "serving_size"),
      calories:               getNum(row, "calories"),
      protein_g:              getNum(row, "protein_g"),
      carbohydrates_g:        getNum(row, "carbohydrates_g"),
      fat_g:                  getNum(row, "fat_g"),
      saturated_fat_g:        getNum(row, "saturated_fat_g"),
      trans_fat_g:            getNum(row, "trans_fat_g"),
      cholesterol_mg:         getNum(row, "cholesterol_mg"),
      sodium_mg:              getNum(row, "sodium_mg"),
      potassium_mg:           getNum(row, "potassium_mg"),
      phosphorus_mg:          getNum(row, "phosphorus_mg"),
      fiber_g:                getNum(row, "fiber_g"),
      sugar_g:                getNum(row, "sugar_g"),
      added_sugar_g:          getStr(row, "added_sugar_g"),
      fluid_ml:               getNum(row, "fluid_ml"),
      caffeine_mg:            getNum(row, "caffeine_mg"),
      allergens:              getStr(row, "allergens"),
      ingredients:            getStr(row, "ingredients"),
      sheet_nutrition_source: getStr(row, "sheet_nutrition_source") || undefined,
      sheet_estimated_fields: getStr(row, "sheet_estimated_fields") || undefined,
    }))
    .filter((r) => r.menu_item.length > 0);
}

/**
 * Return rows for a restaurant chain, using the per-restaurant in-memory cache.
 * Fetches from the chain's dedicated spreadsheet tab (by GID) on a cache miss.
 */
async function getRestaurantRows(canonical: string, gid: string): Promise<NutrientRow[]> {
  const cached = restaurantCache.get(canonical);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.rows;
  }
  const rows = await fetchRestaurantRows(gid);
  restaurantCache.set(canonical, { rows, fetchedAt: Date.now() });
  return rows;
}

// ─── Startup validation ─────────────────────────────────────────────────────────

/**
 * Fetch the column headers from the McDonald's tab (representative tab) and
 * return any COLUMN_LABEL_MAP keys that are absent.  An empty array means all
 * expected columns are present.
 *
 * Uses the McDonald's GID as the representative tab — all tabs share the same
 * column structure.
 *
 * Exported so it can be unit-tested with a mocked fetch.
 */
export async function validateSheetColumns(): Promise<string[]> {
  const mcdonaldsGid = RESTAURANT_GID_MAP["McDonald's"];
  const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&gid=${mcdonaldsGid}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new Error(`gviz fetch failed: ${resp.status}`);

  const text = await resp.text();
  const match = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?\s*$/);
  if (!match) throw new Error("Unexpected gviz response format");

  const payload = JSON.parse(match[1]) as {
    table: { cols: Array<{ label: string }> };
  };

  const presentLabels = new Set(
    payload.table.cols.map((c) => c.label.toLowerCase().trim())
  );
  const expectedLabels = Object.keys(COLUMN_LABEL_MAP);
  return expectedLabels.filter((label) => !presentLabels.has(label));
}

/**
 * Run once at server startup: validate that the sheet has all expected columns
 * AND that each registered restaurant chain's tab has at least one data row.
 *
 * A missing column means that nutrient silently returns null for every row.
 * A chain with 0 rows means every lookup for that chain will fall through to AI
 * estimation — the user sees AI-estimated values presented as official data.
 *
 * Never throws — warnings are the right response, not a crash.
 */
export async function runStartupValidation(): Promise<void> {
  // ── 1. Column check (uses McDonald's tab as representative) ─────────────────
  try {
    const missing = await validateSheetColumns();
    if (missing.length > 0) {
      logger.warn(
        { missingColumns: missing },
        `[restaurantDb] STARTUP: ${missing.length} expected column(s) missing from sheet — ` +
        `affected nutrients will return null. Missing: ${missing.join(", ")}`
      );
    } else {
      logger.info(
        { columnCount: Object.keys(COLUMN_LABEL_MAP).length },
        "[restaurantDb] Startup column check OK — all expected columns present."
      );
    }
  } catch (err) {
    logger.warn({ err }, "[restaurantDb] Startup column check could not run (sheet unreachable).");
  }

  // ── 2. Per-chain row-count check (each chain fetched by its own GID) ────────
  // Warn for any registered chain whose tab has no rows.
  for (const [canonical, gid] of Object.entries(RESTAURANT_GID_MAP)) {
    try {
      const rows = await getRestaurantRows(canonical, gid);
      const count = rows.length;
      if (count === 0) {
        logger.warn(
          { restaurant: canonical },
          `[restaurantDb] STARTUP: No rows found for "${canonical}" (gid=${gid}) — ` +
          `all lookups for this chain will fall through to AI estimation.`
        );
      } else {
        logger.info(
          { restaurant: canonical, rowCount: count },
          `[restaurantDb] Startup data check OK — ${count} rows found for "${canonical}".`
        );
      }
    } catch (err) {
      logger.warn(
        { err, restaurant: canonical },
        `[restaurantDb] Startup row-count check failed for "${canonical}" (gid=${gid}).`
      );
    }
  }
}

// ─── Debug helper ──────────────────────────────────────────────────────────────

export interface RestaurantDebugResult {
  restaurant_resolved: string | null;
  raw_columns: string[];
  mapped_columns: Record<string, string>;   // label → field
  unmapped_columns: string[];
  top_candidates: Array<{ menu_item: string; score: number }>;
  matched_row: NutrientRow | null;
  match_score: number;
  data_source: "sheet" | "sheet+ai" | "ai";
}

export async function debugRestaurantSheet(
  restaurantName: string,
  menuItem: string
): Promise<RestaurantDebugResult> {
  const canonicalName = resolveRestaurantName(restaurantName);
  if (!canonicalName) {
    return {
      restaurant_resolved: null,
      raw_columns: [],
      mapped_columns: {},
      unmapped_columns: [],
      top_candidates: [],
      matched_row: null,
      match_score: 0,
      data_source: "ai",
    };
  }

  // Derive column info from COLUMN_LABEL_MAP — no direct network call needed.
  const mappedColumns: Record<string, string> = { ...COLUMN_LABEL_MAP };
  const rawColumns = Object.keys(COLUMN_LABEL_MAP);
  const unmappedColumns: string[] = [];

  // Score candidates from the chain's own tab.
  let chainRows: NutrientRow[];
  try {
    const gid = RESTAURANT_GID_MAP[canonicalName];
    chainRows = gid ? await getRestaurantRows(canonicalName, gid) : [];
  } catch {
    chainRows = [];
  }

  const scored = chainRows
    .map((row) => ({ menu_item: row.menu_item, score: matchScore(menuItem, row.menu_item) }))
    .sort((a, b) => b.score - a.score);

  const topCandidates = scored.slice(0, 3);
  const best = scored[0];
  const matchedRow =
    best && best.score >= MATCH_THRESHOLD
      ? chainRows.find((r) => r.menu_item === best.menu_item) ?? null
      : null;

  // Use getRestaurantNutrition as the single authoritative source for data_source.
  const lookup = await getRestaurantNutrition(restaurantName, menuItem);
  const dataSource: "sheet" | "sheet+ai" | "ai" = lookup.found
    ? lookup.data_source
    : "ai";

  return {
    restaurant_resolved: canonicalName,
    raw_columns: rawColumns,
    mapped_columns: mappedColumns,
    unmapped_columns: unmappedColumns,
    top_candidates: topCandidates,
    matched_row: matchedRow,
    match_score: best?.score ?? 0,
    data_source: dataSource,
  };
}

// ─── Public API ────────────────────────────────────────────────────────────────

const REQUIRED_NUTRIENTS: Array<keyof NutrientRow> = [
  "calories",
  "protein_g",
  "potassium_mg",
  "sodium_mg",
  "phosphorus_mg",
];

/**
 * Minimum match score to accept a row from the sheet.
 * Lowered from 0.5 to 0.4 because the new F1-based scorer is more accurate —
 * the old threshold was reached with `matched / max(qLen, cLen)` which unfairly
 * penalised short queries against long candidate names.
 */
const MATCH_THRESHOLD = 0.4;

export async function getRestaurantNutrition(
  restaurantName: string,
  menuItem: string
): Promise<RestaurantNutritionLookup> {
  try {
    // Resolve to the canonical name used as the key in RESTAURANT_GID_MAP.
    const canonicalName = resolveRestaurantName(restaurantName);
    if (!canonicalName) return { found: false };

    // Look up the GID for this chain's dedicated spreadsheet tab.
    const gid = RESTAURANT_GID_MAP[canonicalName];
    if (!gid) return { found: false };

    // Fetch this chain's tab by GID (cached per restaurant, 60-min TTL).
    // Each tab contains only that chain's rows — no Restaurant-column filtering needed.
    const chainRows = await getRestaurantRows(canonicalName, gid);
    if (chainRows.length === 0) return { found: false };

    // Find best-matching row within this chain's rows
    let bestRow: NutrientRow | null = null;
    let bestScore = 0;

    for (const row of chainRows) {
      const score = matchScore(menuItem, row.menu_item);
      if (score > bestScore) {
        bestScore = score;
        bestRow = row;
      }
    }

    const ranked = chainRows.map((row) => ({ row, score: matchScore(menuItem, row.menu_item) }))
      .sort((a, b) => b.score - a.score || a.row.menu_item.localeCompare(b.row.menu_item));
  const ambiguous = bestScore < 1 && ranked[1] && ranked[0]!.score - ranked[1].score < 0.08;
    if (!bestRow || bestScore < MATCH_THRESHOLD || ambiguous) {
      let inferred: string | null = null;
      try {
        inferred = await inferRestaurantMenuItem(canonicalName, menuItem, [...new Set(chainRows.map((row) => row.menu_item))]);
      } catch (err) {
        logger.warn({ err }, "[restaurantDb] Menu inference unavailable");
      }
      bestRow = inferred ? chainRows.find((row) => row.menu_item === inferred) ?? null : null;
      if (!bestRow) return { found: false, candidates: ranked.slice(0, 5).map(({ row }) => row.menu_item) };
    }

    // Prefer the sheet's own "Nutrition Source" and "Estimated Fields" columns.
    // Fall back to computed values when the sheet columns are absent or empty.
    const missingFields: string[] = REQUIRED_NUTRIENTS.filter(
      (k) => bestRow![k] == null
    ) as string[];

    const sheetSource = bestRow.sheet_nutrition_source?.trim() ?? "";
    const sheetEstimated = bestRow.sheet_estimated_fields?.trim() ?? "";

    const nutritionSource: RestaurantNutritionResult["nutrition_source"] =
      sheetSource === "Official Restaurant Database" ||
      sheetSource === "Official + AI Estimated Nutrients"
        ? (sheetSource as RestaurantNutritionResult["nutrition_source"])
        : missingFields.length > 0
        ? "Official + AI Estimated Nutrients"
        : "Official Restaurant Database";

    const estimatedFields: string[] = sheetEstimated
      ? sheetEstimated.split(",").map((s) => s.trim()).filter(Boolean)
      : missingFields;

    const dataSource: "sheet" | "sheet+ai" =
      nutritionSource === "Official Restaurant Database" ? "sheet" : "sheet+ai";

    return {
      found: true,
      restaurant: bestRow.restaurant,
      menu_item: bestRow.menu_item,
      serving_size: bestRow.serving_size || null,
      ingredients: bestRow.ingredients || null,
      allergens: bestRow.allergens || null,
      calories: bestRow.calories,
      protein_g: bestRow.protein_g,
      carbohydrates_g: bestRow.carbohydrates_g,
      fat_g: bestRow.fat_g,
      sodium_mg: bestRow.sodium_mg,
      potassium_mg: bestRow.potassium_mg,
      phosphorus_mg: bestRow.phosphorus_mg,
      fluid_ml: bestRow.fluid_ml,
      nutrition_source: nutritionSource,
      estimated_fields: estimatedFields,
      data_source: dataSource,
    };
  } catch (err) {
    // Any error → treat as not found so AI can fall back, but log so it's visible
    logger.error({ err }, "[restaurantDb] getRestaurantNutrition error");
    return { found: false };
  }
}
