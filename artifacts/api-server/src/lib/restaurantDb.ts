/**
 * RestaurantNutritionProvider
 *
 * Fetches official nutrition data from the public Google Sheets restaurant DB
 * using the gviz JSON endpoint (no API key required for public sheets).
 * Caches the full dataset in memory with a 60-minute TTL.
 */
import { logger } from "./logger";

export type NutritionSource =
  | "Official Restaurant Database"
  | "Official + AI Estimated Nutrients"
  | "AI Estimated";

export interface RestaurantNutritionResult {
  found: true;
  restaurant: string;
  menu_item: string;
  serving_size?: string | null;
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
}

export type RestaurantNutritionLookup = RestaurantNutritionResult | RestaurantNutritionNotFound;

// ─── Sheet registry ────────────────────────────────────────────────────────────

const SPREADSHEET_ID = "1gTQ0Dn3_Mrp6j1OqseLogoqRFl0_ZrA_F4JSK6Wvnvg";

// Map of normalized restaurant name → sheet name in the spreadsheet
const RESTAURANT_SHEET_MAP: Record<string, string> = {
  "chick-fil-a": "Chick-fil-A",
  "chickfila": "Chick-fil-A",
  "chick fil a": "Chick-fil-A",
  "bojangles": "Bojangles",
  "bojangles'": "Bojangles",
  "mcdonalds": "McDonald's",
  "mcdonald's": "McDonald's",
  "mc donalds": "McDonald's",
  "chipotle": "Chipotle",
  "chipotle mexican grill": "Chipotle",
  "subway": "Subway",
  "taco bell": "Taco Bell",
  "tacobell": "Taco Bell",
  "shake shack": "Shake Shack",
  "shakeshack": "Shake Shack",
  "starbucks": "Starbucks",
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
const sheetCache = new Map<string, CacheEntry>();

/** Clear the in-memory sheet cache. Intended for use in tests only. */
export function clearSheetCache(): void {
  sheetCache.clear();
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
  "venti", "grande", "tall", "short",
  // generic size words
  "small", "medium", "large", "xl", "sm",
  // order modifiers
  "no", "without", "extra", "add",
  // articles and connectors
  "with", "the", "a", "an", "and",
]);

/** Tokenize for menu-item matching: normalize + strip noise words. */
function tokenizeForMatch(s: string): string[] {
  return normalize(s)
    .split(" ")
    .filter((w) => w.length > 1 && !MENU_NOISE_WORDS.has(w));
}

// Pre-normalize all map keys once at module load so the lookup always compares
// normalized strings to normalized strings. Without this, apostrophes and
// hyphens in user input (e.g. "McDonald's" → "mcdonald s") would never match
// map keys that were written before normalization was applied.
const NORMALIZED_SHEET_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(RESTAURANT_SHEET_MAP).map(([k, v]) => [normalize(k), v])
);

function resolveSheetName(restaurantName: string): string | null {
  const norm = normalize(restaurantName);
  return NORMALIZED_SHEET_MAP[norm] ?? null;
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
function matchScore(query: string, candidate: string): number {
  const qNorm = normalize(query);
  const cNorm = normalize(candidate);

  // Tier 1: exact match after basic normalization
  if (qNorm === cNorm) return 1.0;

  const qTokens = tokenizeForMatch(query);
  const cTokens = tokenizeForMatch(candidate);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;

  const cSet = new Set(cTokens);
  const matched = qTokens.filter((t) => cSet.has(t)).length;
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

async function fetchSheetRows(sheetName: string): Promise<NutrientRow[]> {
  const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(sheetName)}`;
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

  // Build column index map: internal field name → column index
  const colIndex: Record<string, number> = {};
  cols.forEach((c, i) => {
    const fieldName = COLUMN_LABEL_MAP[c.label.toLowerCase().trim()];
    if (fieldName) colIndex[fieldName] = i;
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

  const result = rows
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
      sheet_nutrition_source: getStr(row, "sheet_nutrition_source"),
      sheet_estimated_fields: getStr(row, "sheet_estimated_fields"),
    }))
    .filter((r) => r.menu_item.length > 0);

  // ── Cross-restaurant contamination guard ────────────────────────────────────
  // gviz silently returns the default/first sheet when the requested tab name
  // doesn't exist. Guard against that by verifying that at least one returned
  // row's `restaurant` column fuzzy-matches the expected sheet name. Rows with
  // an empty `restaurant` column are skipped (not all sheets populate it), so
  // the guard only fires when a non-empty `restaurant` value is present and
  // none of them match — a clear sign the wrong sheet's data was returned.
  const rowsWithRestaurant = result.filter((r) => r.restaurant.length > 0);
  if (rowsWithRestaurant.length > 0) {
    const anyMatch = rowsWithRestaurant.some(
      (r) => matchScore(sheetName, r.restaurant) >= 0.3
    );
    if (!anyMatch) {
      // Wrong sheet's data — treat as empty so callers fall through to AI
      return [];
    }
  }

  return result;
}

// ─── Startup column validation ─────────────────────────────────────────────────

/**
 * Fetch the column headers from `sheetName` and return any COLUMN_LABEL_MAP
 * keys that are absent.  An empty array means all expected columns are present.
 *
 * Exported so it can be unit-tested with a mocked fetch.
 */
export async function validateSheetColumns(sheetName: string): Promise<string[]> {
  const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(sheetName)}`;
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
 * Run once at server startup: fetch the header row from every registered sheet
 * tab and log a structured warning for every expected column that is absent.
 *
 * A missing column means that nutrient silently returns null for every row of
 * that chain and the lookup falls through to AI estimation — exactly the class
 * of bug this check is designed to surface early.
 *
 * Validates ALL unique tab names so a column renamed only on one chain's tab is
 * caught, not just problems on the first sheet.  Never throws.
 */
export async function runStartupColumnValidation(): Promise<void> {
  // Deduplicate: multiple alias keys (e.g. "mcdonalds" and "mcdonald s") point
  // to the same tab, so validate each tab name exactly once.
  const uniqueSheets = [...new Set(Object.values(RESTAURANT_SHEET_MAP))];

  for (const sheetName of uniqueSheets) {
    try {
      const missing = await validateSheetColumns(sheetName);
      if (missing.length > 0) {
        logger.warn(
          { sheet: sheetName, missingColumns: missing },
          `[restaurantDb] STARTUP WARNING: ${missing.length} expected column(s) are missing ` +
          `from the "${sheetName}" sheet — affected nutrients will silently return null ` +
          `and fall through to AI estimation. Missing: ${missing.join(", ")}`
        );
      } else {
        logger.info(
          { sheet: sheetName, columnCount: Object.keys(COLUMN_LABEL_MAP).length },
          `[restaurantDb] Startup check OK — all expected columns present in "${sheetName}".`
        );
      }
    } catch (err) {
      logger.warn(
        { sheet: sheetName, err },
        `[restaurantDb] Startup column validation could not run for "${sheetName}" (sheet unreachable).`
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
  const sheetName = resolveSheetName(restaurantName);
  if (!sheetName) {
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
  // The map is the single source of truth for what columns the sheet exposes.
  const mappedColumns: Record<string, string> = { ...COLUMN_LABEL_MAP };
  const rawColumns = Object.keys(COLUMN_LABEL_MAP);
  // All known columns are mapped by definition; unknown columns would need a
  // live fetch to detect, but that's unreliable. Report empty unmapped list.
  const unmappedColumns: string[] = [];

  // Score all candidates using the (possibly cached) rows — no new network call.
  let rows: NutrientRow[];
  try {
    rows = await getSheetRows(sheetName);
  } catch {
    rows = [];
  }

  const scored = rows
    .map((row) => ({ menu_item: row.menu_item, score: matchScore(menuItem, row.menu_item) }))
    .sort((a, b) => b.score - a.score);

  const topCandidates = scored.slice(0, 3);
  const best = scored[0];
  const matchedRow =
    best && best.score >= MATCH_THRESHOLD
      ? rows.find((r) => r.menu_item === best.menu_item) ?? null
      : null;

  // Use getRestaurantNutrition as the single authoritative source for data_source.
  const lookup = await getRestaurantNutrition(restaurantName, menuItem);
  const dataSource: "sheet" | "sheet+ai" | "ai" = lookup.found
    ? lookup.data_source
    : "ai";

  return {
    restaurant_resolved: sheetName,
    raw_columns: rawColumns,
    mapped_columns: mappedColumns,
    unmapped_columns: unmappedColumns,
    top_candidates: topCandidates,
    matched_row: matchedRow,
    match_score: best?.score ?? 0,
    data_source: dataSource,
  };
}

async function getSheetRows(sheetName: string): Promise<NutrientRow[]> {
  const cached = sheetCache.get(sheetName);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.rows;
  }
  const rows = await fetchSheetRows(sheetName);
  sheetCache.set(sheetName, { rows, fetchedAt: Date.now() });
  return rows;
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
    const sheetName = resolveSheetName(restaurantName);
    if (!sheetName) return { found: false };

    const rows = await getSheetRows(sheetName);
    if (rows.length === 0) return { found: false };

    // Find best-matching row
    let bestRow: NutrientRow | null = null;
    let bestScore = 0;

    for (const row of rows) {
      const score = matchScore(menuItem, row.menu_item);
      if (score > bestScore) {
        bestScore = score;
        bestRow = row;
      }
    }

    if (!bestRow || bestScore < MATCH_THRESHOLD) return { found: false };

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
    console.error("[restaurantDb] getRestaurantNutrition error:", err);
    return { found: false };
  }
}
