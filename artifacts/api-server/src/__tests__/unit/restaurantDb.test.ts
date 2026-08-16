/**
 * Unit tests for restaurantDb.ts
 *
 * Covers:
 * - Restaurant-column filtering (no cross-chain contamination)
 * - Taco Bell / non-McDonald's returns not-found when sheet has no rows for them
 * - data_source single source of truth
 * - validateSheetColumns — startup column-presence check
 * - runStartupValidation — column check + per-chain row-count warnings
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getRestaurantNutrition,
  clearSheetCache,
  validateSheetColumns,
  runStartupValidation,
} from "../../lib/restaurantDb.js";
import { logger } from "../../lib/logger.js";

// ── gviz response builders ────────────────────────────────────────────────────

function buildGvizPayload(
  restaurant: string,
  items: Array<{
    menu_item: string;
    sodium_mg: number;
    potassium_mg: number;
    phosphorus_mg: number;
    calories: number;
    protein_g: number;
  }>
) {
  const cols = [
    { label: "Restaurant",      id: "A", type: "string" },
    { label: "Menu Item",       id: "B", type: "string" },
    { label: "Sodium (mg)",     id: "C", type: "number" },
    { label: "Potassium (mg)",  id: "D", type: "number" },
    { label: "Phosphorus (mg)", id: "E", type: "number" },
    { label: "Calories (kcal)", id: "F", type: "number" },
    { label: "Protein (g)",     id: "G", type: "number" },
  ];
  const rows = items.map((item) => ({
    c: [
      { v: restaurant },
      { v: item.menu_item },
      { v: item.sodium_mg },
      { v: item.potassium_mg },
      { v: item.phosphorus_mg },
      { v: item.calories },
      { v: item.protein_g },
    ],
  }));
  const json = JSON.stringify({ status: "ok", table: { cols, rows } });
  return `google.visualization.Query.setResponse(${json});`;
}

/** Build a multi-restaurant payload for testing cross-chain filtering. */
function buildMultiRestaurantPayload(
  entries: Array<{
    restaurant: string;
    menu_item: string;
    sodium_mg: number;
    potassium_mg: number;
    phosphorus_mg: number;
    calories: number;
    protein_g: number;
  }>
) {
  const cols = [
    { label: "Restaurant",      id: "A", type: "string" },
    { label: "Menu Item",       id: "B", type: "string" },
    { label: "Sodium (mg)",     id: "C", type: "number" },
    { label: "Potassium (mg)",  id: "D", type: "number" },
    { label: "Phosphorus (mg)", id: "E", type: "number" },
    { label: "Calories (kcal)", id: "F", type: "number" },
    { label: "Protein (g)",     id: "G", type: "number" },
  ];
  const rows = entries.map((e) => ({
    c: [
      { v: e.restaurant },
      { v: e.menu_item },
      { v: e.sodium_mg },
      { v: e.potassium_mg },
      { v: e.phosphorus_mg },
      { v: e.calories },
      { v: e.protein_g },
    ],
  }));
  const json = JSON.stringify({ status: "ok", table: { cols, rows } });
  return `google.visualization.Query.setResponse(${json});`;
}

function mockFetch(body: string, ok = true) {
  return vi.fn().mockResolvedValue({
    ok,
    text: () => Promise.resolve(body),
  });
}

// ── helpers ───────────────────────────────────────────────────────────────────

beforeEach(() => {
  clearSheetCache();
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("getRestaurantNutrition — Restaurant-column filtering", () => {
  it("returns not-found when the sheet has no rows for the requested chain", async () => {
    // Sheet contains only McDonald's rows — Bojangles has 0 rows.
    // Before this fix, the code would fetch McDonald's data for any tab name
    // and fuzzy-match a Bojangles item against McDonald's menu.
    const mcdonaldsData = buildGvizPayload("McDonald's", [
      { menu_item: "Big Mac",  sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
      { menu_item: "McDouble", sodium_mg: 850,  potassium_mg: 380, phosphorus_mg: 280, calories: 400, protein_g: 22 },
    ]);
    vi.stubGlobal("fetch", mockFetch(mcdonaldsData));

    const result = await getRestaurantNutrition("Bojangles", "Chicken Biscuit");
    expect(result.found).toBe(false);
  });

  it("returns not-found for Taco Bell when sheet has only McDonald's rows", async () => {
    // Regression test for the Crispy Potato Soft Taco bug:
    // expected Calories 270 / Protein 6g / Sodium 520mg / Potassium 500mg / Phosphorus 180mg
    // but the app returned AI-estimated values (290 / 19.7g / 542 / 226 / 233)
    // because Taco Bell's rows were absent — the code was silently searching McDonald's.
    const mcdonaldsData = buildGvizPayload("McDonald's", [
      { menu_item: "Hamburger",   sodium_mg: 430, potassium_mg: 250, phosphorus_mg: 170, calories: 250, protein_g: 12 },
      { menu_item: "Cheeseburger", sodium_mg: 680, potassium_mg: 310, phosphorus_mg: 210, calories: 300, protein_g: 15 },
    ]);
    vi.stubGlobal("fetch", mockFetch(mcdonaldsData));

    const result = await getRestaurantNutrition("Taco Bell", "Crispy Potato Soft Taco");
    // Must return not-found (honest AI fallback), NOT McDonald's data mislabeled as Taco Bell
    expect(result.found).toBe(false);
  });

  it("returns found with correct data when the chain has rows in the sheet", async () => {
    const bojanglesData = buildGvizPayload("Bojangles", [
      { menu_item: "Chicken Biscuit", sodium_mg: 1090, potassium_mg: 350, phosphorus_mg: 310, calories: 454, protein_g: 19 },
    ]);
    vi.stubGlobal("fetch", mockFetch(bojanglesData));

    const result = await getRestaurantNutrition("Bojangles", "Chicken Biscuit");
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.restaurant).toBe("Bojangles");
      expect(result.sodium_mg).toBe(1090);
    }
  });

  it("filters correctly when the sheet has rows for multiple chains", async () => {
    // Simulate a realistic single-tab sheet with both McDonald's and Taco Bell data.
    const multiData = buildMultiRestaurantPayload([
      { restaurant: "McDonald's", menu_item: "Big Mac",                   sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
      { restaurant: "Taco Bell",  menu_item: "Crispy Potato Soft Taco",   sodium_mg: 520,  potassium_mg: 500, phosphorus_mg: 180, calories: 270, protein_g: 6  },
      { restaurant: "Taco Bell",  menu_item: "Crunchy Taco",              sodium_mg: 310,  potassium_mg: 190, phosphorus_mg: 120, calories: 170, protein_g: 8  },
    ]);
    vi.stubGlobal("fetch", mockFetch(multiData));

    // Taco Bell lookup must return Taco Bell nutrition — not McDonald's
    const result = await getRestaurantNutrition("Taco Bell", "Crispy Potato Soft Taco");
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.restaurant).toBe("Taco Bell");
      expect(result.calories).toBe(270);
      expect(result.protein_g).toBe(6);
      expect(result.sodium_mg).toBe(520);
      expect(result.potassium_mg).toBe(500);
      expect(result.phosphorus_mg).toBe(180);
    }
  });

  it("McDonald's lookup is unaffected — still returns correct data", async () => {
    const data = buildGvizPayload("McDonald's", [
      { menu_item: "Big Mac", sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
    ]);
    vi.stubGlobal("fetch", mockFetch(data));

    const result = await getRestaurantNutrition("McDonalds", "Big Mac");
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.restaurant).toBe("McDonald's");
      expect(result.sodium_mg).toBe(1040);
    }
  });
});

describe("getRestaurantNutrition — data_source single source of truth", () => {
  it("returns data_source: 'sheet' for a fully-official row", async () => {
    const data = buildGvizPayload("McDonald's", [
      { menu_item: "Big Mac", sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
    ]);
    vi.stubGlobal("fetch", mockFetch(data));

    const result = await getRestaurantNutrition("McDonalds", "Big Mac");
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.data_source).toBe("sheet");
      expect(result.nutrition_source).toBe("Official Restaurant Database");
    }
  });

  it("returns found: false for an unrecognized restaurant (no fetch needed)", async () => {
    const result = await getRestaurantNutrition("Unknown Diner", "Mystery Burger");
    expect(result.found).toBe(false);
  });
});

// ─── validateSheetColumns — startup column-presence check ─────────────────────

/**
 * Build a minimal gviz response payload whose columns exactly match the
 * provided label strings. All columns are typed as "string" for simplicity —
 * the validator only inspects labels, not types.
 */
function buildGvizWithColumns(labels: string[]): string {
  const cols = labels.map((label, i) => ({
    id: String.fromCharCode(65 + i),
    label,
    type: "string",
  }));
  const json = JSON.stringify({ status: "ok", table: { cols, rows: [] } });
  return `google.visualization.Query.setResponse(${json});`;
}

/** All column labels the code currently expects (lowercase, as in COLUMN_LABEL_MAP). */
const ALL_EXPECTED_LABELS = [
  "restaurant",
  "category",
  "menu item",
  "serving size",
  "calories (kcal)",
  "protein (g)",
  "carbohydrates (g)",
  "fat (g)",
  "saturated fat (g)",
  "trans fat (g)",
  "cholesterol (mg)",
  "sodium (mg)",
  "potassium (mg)",
  "phosphorus (mg)",
  "fiber (g)",
  "sugar (g)",
  "added sugar (g)",
  "fluid amount (ml)",
  "caffeine (mg)",
  "allergens",
  "ingredients",
  "nutrition source",
  "estimated fields",
];

describe("validateSheetColumns — startup column-presence check", () => {
  it("returns an empty array when all expected columns are present", async () => {
    vi.stubGlobal("fetch", mockFetch(buildGvizWithColumns(ALL_EXPECTED_LABELS)));
    const missing = await validateSheetColumns();
    expect(missing).toEqual([]);
  });

  it("returns the names of columns that are absent from the sheet", async () => {
    const partialLabels = ALL_EXPECTED_LABELS.filter(
      (l) => !["sodium (mg)", "potassium (mg)", "phosphorus (mg)"].includes(l)
    );
    vi.stubGlobal("fetch", mockFetch(buildGvizWithColumns(partialLabels)));
    const missing = await validateSheetColumns();
    expect(missing).toContain("sodium (mg)");
    expect(missing).toContain("potassium (mg)");
    expect(missing).toContain("phosphorus (mg)");
    expect(missing).toHaveLength(3);
  });

  it("is case-insensitive — sheet headers in Title Case are still matched", async () => {
    const titleCaseLabels = ALL_EXPECTED_LABELS.map(
      (l) => l.replace(/\b\w/g, (c) => c.toUpperCase())
    );
    vi.stubGlobal("fetch", mockFetch(buildGvizWithColumns(titleCaseLabels)));
    const missing = await validateSheetColumns();
    expect(missing).toEqual([]);
  });

  it("throws when the sheet fetch returns a non-OK HTTP status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 403, text: () => Promise.resolve("") })
    );
    await expect(validateSheetColumns()).rejects.toThrow("gviz fetch failed: 403");
  });
});

// ─── runStartupValidation — column + per-chain row-count checks ───────────────

describe("runStartupValidation — column check + per-chain row-count warnings", () => {
  it("logs a warning for every registered chain that has 0 rows in the sheet", async () => {
    // Sheet contains only McDonald's rows — every other registered chain has 0.
    const mcdonaldsOnlyBody = buildGvizPayload("McDonald's", [
      { menu_item: "Big Mac", sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
    ]);
    // validateSheetColumns also fetches, so use the same payload for all calls.
    vi.stubGlobal("fetch", mockFetch(mcdonaldsOnlyBody));

    const warnSpy = vi.spyOn(logger, "warn");
    const infoSpy = vi.spyOn(logger, "info");

    await runStartupValidation();

    // McDonald's has data — should appear in info, not warn
    const mcWarn = warnSpy.mock.calls.find(
      ([m]) => typeof m === "object" && m !== null && (m as Record<string, unknown>)["restaurant"] === "McDonald's"
    );
    expect(mcWarn).toBeUndefined();

    const mcInfo = infoSpy.mock.calls.find(
      ([m]) => typeof m === "object" && m !== null && (m as Record<string, unknown>)["restaurant"] === "McDonald's"
    );
    expect(mcInfo).toBeDefined();

    // Taco Bell has 0 rows — must produce a warning
    const tbWarn = warnSpy.mock.calls.find(
      ([m]) => typeof m === "object" && m !== null && (m as Record<string, unknown>)["restaurant"] === "Taco Bell"
    );
    expect(tbWarn).toBeDefined();
  });

  it("logs only info (no row-count warnings) when all chains have data", async () => {
    // Supply at least one row for every registered canonical name.
    const allChainsData = buildMultiRestaurantPayload([
      { restaurant: "McDonald's",  menu_item: "Big Mac",          sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
      { restaurant: "Chick-fil-A", menu_item: "Chicken Sandwich", sodium_mg: 1350, potassium_mg: 490, phosphorus_mg: 340, calories: 440, protein_g: 28 },
      { restaurant: "Bojangles",   menu_item: "Chicken Biscuit",  sodium_mg: 1090, potassium_mg: 350, phosphorus_mg: 310, calories: 454, protein_g: 19 },
      { restaurant: "Chipotle",    menu_item: "Chicken Bowl",     sodium_mg: 1060, potassium_mg: 820, phosphorus_mg: 470, calories: 650, protein_g: 47 },
      { restaurant: "Subway",      menu_item: "Turkey Breast",    sodium_mg: 460,  potassium_mg: 230, phosphorus_mg: 170, calories: 280, protein_g: 18 },
      { restaurant: "Taco Bell",   menu_item: "Crunchy Taco",     sodium_mg: 310,  potassium_mg: 190, phosphorus_mg: 120, calories: 170, protein_g: 8  },
      { restaurant: "Shake Shack", menu_item: "ShackBurger",      sodium_mg: 710,  potassium_mg: 440, phosphorus_mg: 310, calories: 500, protein_g: 24 },
      { restaurant: "Starbucks",   menu_item: "Caffe Latte",      sodium_mg: 150,  potassium_mg: 380, phosphorus_mg: 200, calories: 190, protein_g: 13 },
    ]);
    vi.stubGlobal("fetch", mockFetch(allChainsData));

    const warnSpy = vi.spyOn(logger, "warn");

    await runStartupValidation();

    // No row-count warnings should fire for any chain
    const rowCountWarns = warnSpy.mock.calls.filter(
      ([m]) => typeof m === "object" && m !== null && "restaurant" in (m as object)
    );
    expect(rowCountWarns).toHaveLength(0);
  });

  it("logs a column-missing warning when a CKD-critical column is absent", async () => {
    const missingCritical = ALL_EXPECTED_LABELS.filter(
      (l) => !["potassium (mg)", "phosphorus (mg)"].includes(l)
    );
    // Use a payload that has these labels missing — but still has at least one row
    // so the row-count check doesn't also warn (keeps the column test isolated).
    const body = buildGvizWithColumns(missingCritical);
    vi.stubGlobal("fetch", mockFetch(body));

    const warnSpy = vi.spyOn(logger, "warn");

    await runStartupValidation();

    // A column-missing warning should fire (no {restaurant} key — distinguishes
    // it from row-count warnings)
    const colWarn = warnSpy.mock.calls.find(
      ([m]) => typeof m === "object" && m !== null && "missingColumns" in (m as object)
    );
    expect(colWarn).toBeDefined();
    const meta = colWarn![0] as Record<string, unknown>;
    expect(meta["missingColumns"]).toContain("potassium (mg)");
    expect(meta["missingColumns"]).toContain("phosphorus (mg)");
  });
});
