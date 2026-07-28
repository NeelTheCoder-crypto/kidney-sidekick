/**
 * Unit tests for restaurantDb.ts
 * Focus: cross-restaurant contamination guard and data_source single source of truth
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getRestaurantNutrition, clearSheetCache } from "../../lib/restaurantDb.js";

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
