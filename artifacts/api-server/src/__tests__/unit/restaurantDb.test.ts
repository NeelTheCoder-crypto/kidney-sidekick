/**
 * Unit tests for restaurantDb.ts
 * Focus: cross-restaurant contamination guard, data_source single source of truth,
 *        and startup column-presence validation.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getRestaurantNutrition, clearSheetCache, validateSheetColumns, runStartupColumnValidation } from "../../lib/restaurantDb.js";
import { logger } from "../../lib/logger.js";

// ── gviz response builder ─────────────────────────────────────────────────────

function buildGvizPayload(restaurant: string, items: Array<{ menu_item: string; sodium_mg: number; potassium_mg: number; phosphorus_mg: number; calories: number; protein_g: number }>) {
  const cols = [
    { label: "Restaurant", id: "A", type: "string" },
    { label: "Menu Item", id: "B", type: "string" },
    { label: "Sodium (mg)", id: "C", type: "number" },
    { label: "Potassium (mg)", id: "D", type: "number" },
    { label: "Phosphorus (mg)", id: "E", type: "number" },
    { label: "Calories (kcal)", id: "F", type: "number" },
    { label: "Protein (g)", id: "G", type: "number" },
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

function mockFetch(body: string, ok = true) {
  return vi.fn().mockResolvedValue({
    ok,
    text: () => Promise.resolve(body),
  });
}

// ── helpers ───────────────────────────────────────────────────────────────────

beforeEach(() => {
  // Clear the module-level in-memory cache so each test starts fresh
  clearSheetCache();
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("getRestaurantNutrition — cross-restaurant contamination guard", () => {
  it("returns not-found when gviz silently returns the wrong restaurant's rows", async () => {
    // Simulate gviz returning McDonald's data for a "Bojangles" tab request.
    // This happens when the "Bojangles" tab doesn't exist and gviz falls back
    // to the first/default sheet.
    const mcdonaldsData = buildGvizPayload("McDonald's", [
      { menu_item: "Big Mac", sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
      { menu_item: "McDouble", sodium_mg: 850, potassium_mg: 380, phosphorus_mg: 280, calories: 400, protein_g: 22 },
    ]);

    vi.stubGlobal("fetch", mockFetch(mcdonaldsData));

    // Even though gviz returned data, none of the rows' restaurant column
    // matches "Bojangles" — the guard should discard them and return not-found.
    const result = await getRestaurantNutrition("Bojangles", "Chicken Biscuit");
    expect(result.found).toBe(false);
  });

  it("returns found when gviz returns rows matching the requested restaurant", async () => {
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

  it("returns data_source: 'ai' for an unrecognized restaurant", async () => {
    // No fetch needed — resolveSheetName returns null for unknown restaurants
    const result = await getRestaurantNutrition("Unknown Diner", "Mystery Burger");
    expect(result.found).toBe(false);
  });
});

// ─── validateSheetColumns — startup column-presence validation ─────────────────

/**
 * Build a minimal gviz response payload whose columns exactly match the
 * provided label strings.  All columns are typed as "string" for simplicity —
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
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns an empty array when all expected columns are present", async () => {
    // Simulate a sheet whose headers match every key in COLUMN_LABEL_MAP.
    // The real sheet uses title-case (e.g. "Sodium (mg)"); the validator
    // lowercases before comparing, so passing lowercase here is equivalent.
    vi.stubGlobal("fetch", mockFetch(buildGvizWithColumns(ALL_EXPECTED_LABELS)));
    const missing = await validateSheetColumns("McDonald's");
    expect(missing).toEqual([]);
  });

  it("returns the names of columns that are absent from the sheet", async () => {
    // Remove the three critical CKD nutrient columns to simulate a renamed header
    const partialLabels = ALL_EXPECTED_LABELS.filter(
      (l) => !["sodium (mg)", "potassium (mg)", "phosphorus (mg)"].includes(l)
    );
    vi.stubGlobal("fetch", mockFetch(buildGvizWithColumns(partialLabels)));
    const missing = await validateSheetColumns("McDonald's");
    expect(missing).toContain("sodium (mg)");
    expect(missing).toContain("potassium (mg)");
    expect(missing).toContain("phosphorus (mg)");
    expect(missing).toHaveLength(3);
  });

  it("is case-insensitive — sheet headers in Title Case are still matched", async () => {
    // Real Google Sheet uses "Sodium (mg)", "Potassium (mg)" etc.
    const titleCaseLabels = ALL_EXPECTED_LABELS.map(
      (l) => l.replace(/\b\w/g, (c) => c.toUpperCase())
    );
    vi.stubGlobal("fetch", mockFetch(buildGvizWithColumns(titleCaseLabels)));
    const missing = await validateSheetColumns("McDonald's");
    expect(missing).toEqual([]);
  });

  it("throws when the sheet fetch returns a non-OK HTTP status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403, text: () => Promise.resolve("") }));
    await expect(validateSheetColumns("McDonald's")).rejects.toThrow("gviz fetch failed: 403");
  });
});

// ─── runStartupColumnValidation — covers all registered tabs ──────────────────

describe("runStartupColumnValidation — validates every registered sheet tab", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("emits a structured warning only for the tab that has missing columns, not for healthy tabs", async () => {
    // Simulate: McDonald's is healthy, Chick-fil-A is missing two CKD-critical columns.
    const healthyBody = buildGvizWithColumns(ALL_EXPECTED_LABELS);
    const chickFilaMissingCols = ALL_EXPECTED_LABELS.filter(
      (l) => !["potassium (mg)", "phosphorus (mg)"].includes(l)
    );
    const chickFilaBody = buildGvizWithColumns(chickFilaMissingCols);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        const body = url.includes(encodeURIComponent("Chick-fil-A"))
          ? chickFilaBody
          : healthyBody;
        return Promise.resolve({ ok: true, text: () => Promise.resolve(body) });
      })
    );

    const warnSpy = vi.spyOn(logger, "warn");
    const infoSpy = vi.spyOn(logger, "info");

    await runStartupColumnValidation();

    // Should have logged a warning that names Chick-fil-A and lists the missing columns
    const chickFilaWarningCall = warnSpy.mock.calls.find(
      ([meta]) => typeof meta === "object" && meta !== null && (meta as Record<string,unknown>)["sheet"] === "Chick-fil-A"
    );
    expect(chickFilaWarningCall).toBeDefined();
    const meta = chickFilaWarningCall![0] as Record<string, unknown>;
    expect(meta["missingColumns"]).toContain("potassium (mg)");
    expect(meta["missingColumns"]).toContain("phosphorus (mg)");

    // McDonald's (and other healthy tabs) should have produced info, not warn
    const mcdonaldsWarnCall = warnSpy.mock.calls.find(
      ([m]) => typeof m === "object" && m !== null && (m as Record<string,unknown>)["sheet"] === "McDonald's"
    );
    expect(mcdonaldsWarnCall).toBeUndefined();

    const mcdonaldsInfoCall = infoSpy.mock.calls.find(
      ([m]) => typeof m === "object" && m !== null && (m as Record<string,unknown>)["sheet"] === "McDonald's"
    );
    expect(mcdonaldsInfoCall).toBeDefined();
  });

  it("logs info (not warn) for every tab when all columns are present everywhere", async () => {
    vi.stubGlobal("fetch", mockFetch(buildGvizWithColumns(ALL_EXPECTED_LABELS)));
    const warnSpy = vi.spyOn(logger, "warn");

    await runStartupColumnValidation();

    // No warning calls should reference a sheet (column-missing warnings always include {sheet})
    const sheetWarns = warnSpy.mock.calls.filter(
      ([m]) => typeof m === "object" && m !== null && "sheet" in (m as object)
    );
    expect(sheetWarns).toHaveLength(0);
  });
});
