/**
 * RestaurantNutritionProvider
 *
 * Fetches official nutrition data from the public Google Sheets restaurant DB
 * using the gviz JSON endpoint (no API key required for public sheets).
 * Caches the full dataset in memory with a 60-minute TTL.
 */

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
  sodium_mg: number | null;
  potassium_mg: number | null;
  phosphorus_mg: number | null;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 60 minutes
const sheetCache = new Map<string, CacheEntry>();

// ─── String normalization helpers ──────────────────────────────────────────────

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveSheetName(restaurantName: string): string | null {
  const norm = normalize(restaurantName);
  return RESTAURANT_SHEET_MAP[norm] ?? null;
}

// Tokenize into words for partial matching
function tokenize(s: string): string[] {
  return normalize(s).split(" ").filter(Boolean);
}

/**
 * Score how well `candidate` matches `query`.
 * Returns 0–1: 1.0 = exact normalized match.
 */
function matchScore(query: string, candidate: string): number {
  const qNorm = normalize(query);
  const cNorm = normalize(candidate);

  // Exact match
  if (qNorm === cNorm) return 1.0;

  // One contains the other
  if (cNorm.includes(qNorm) || qNorm.includes(cNorm)) return 0.9;

  // Token overlap
  const qTokens = tokenize(query);
  const cTokens = new Set(tokenize(candidate));
  const matched = qTokens.filter((t) => cTokens.has(t)).length;
  if (matched === 0) return 0;
  return matched / Math.max(qTokens.length, cTokens.size);
}

// ─── gviz fetch & parse ────────────────────────────────────────────────────────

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

  // Build column index map (case-insensitive label → col index)
  const colIndex: Record<string, number> = {};
  cols.forEach((c, i) => {
    colIndex[c.label.toLowerCase().replace(/\s+/g, "_")] = i;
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
      restaurant:      getStr(row, "restaurant"),
      category:        getStr(row, "category"),
      menu_item:       getStr(row, "menu_item"),
      serving_size:    getStr(row, "serving_size"),
      calories:        getNum(row, "calories"),
      protein_g:       getNum(row, "protein_g"),
      carbohydrates_g: getNum(row, "carbohydrates_g"),
      fat_g:           getNum(row, "fat_g"),
      sodium_mg:       getNum(row, "sodium_mg"),
      potassium_mg:    getNum(row, "potassium_mg"),
      phosphorus_mg:   getNum(row, "phosphorus_mg"),
    }))
    .filter((r) => r.menu_item.length > 0);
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

const MATCH_THRESHOLD = 0.5;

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

    // Determine which required nutrients are present vs missing
    const missingFields: string[] = REQUIRED_NUTRIENTS.filter(
      (k) => bestRow![k] == null
    ) as string[];

    const nutritionSource: RestaurantNutritionResult["nutrition_source"] =
      missingFields.length > 0
        ? "Official + AI Estimated Nutrients"
        : "Official Restaurant Database";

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
      fluid_ml: null, // not in the spreadsheet; always AI-estimated if needed
      nutrition_source: nutritionSource,
      estimated_fields: missingFields,
    };
  } catch {
    // Any error → treat as not found, AI fallback
    return { found: false };
  }
}
