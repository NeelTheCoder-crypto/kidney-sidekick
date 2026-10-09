/**
 * Unit tests for restaurantDb.ts
 *
 * Covers:
 * - GID-based routing — each restaurant chain is fetched via its own gid= tab ID
 * - Taco Bell, Chipotle, and other non-McDonald's chains return their real data
 * - data_source single source of truth
 * - validateSheetColumns — startup column-presence check (uses McDonald's GID)
 * - runStartupValidation — column check + per-chain row-count warnings
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getRestaurantNutrition,
  clearSheetCache,
  validateSheetColumns,
  runStartupValidation,
  matchScore,
} from "../../lib/restaurantDb.js";
import { logger } from "../../lib/logger.js";
import { inferRestaurantMenuItem } from "../../lib/ai.js";
vi.mock("../../lib/ai.js", () => ({ inferRestaurantMenuItem: vi.fn().mockResolvedValue(null) }));

describe("menu wording", () => {
  it("recognizes misspellings and common short names", () => {
    expect(matchScore("chiken sandwitch", "Chicken Sandwich")).toBeGreaterThan(0.8);
    expect(matchScore("bigmac", "Big Mac")).toBeGreaterThan(0.8);
    expect(matchScore("grande strawberry frap", "Grande Strawberry Frappuccino")).toBeGreaterThan(0.8);
  });
  it("keeps a requested size relevant to the match", () => {
    expect(matchScore("grande latte", "Grande Latte")).toBeGreaterThan(matchScore("grande latte", "Tall Latte"));
  });
});

// ── GID constants (must match RESTAURANT_GID_MAP in restaurantDb.ts) ──────────

const GIDS = {
  "McDonald's":  "2108602743",
  "Subway":      "1530826361",
  "Starbucks":   "1969148883",
  "Shake Shack": "1403839902",
  "Bojangles":   "1739520168",
  "Chick-fil-A": "1721403605",
  "Taco Bell":   "1610936027",
  "Chipotle":    "732716810",
} as const;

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

/** Build a minimal gviz response with no data rows (just column headers). */
function buildEmptyGvizPayload(withAllColumns = false): string {
  const cols = withAllColumns
    ? ALL_EXPECTED_LABELS.map((label, i) => ({
        id: String.fromCharCode(65 + i),
        label,
        type: "string",
      }))
    : [
        { label: "Restaurant", id: "A", type: "string" },
        { label: "Menu Item",  id: "B", type: "string" },
      ];
  const json = JSON.stringify({ status: "ok", table: { cols, rows: [] } });
  return `google.visualization.Query.setResponse(${json});`;
}

/** Simple mock: returns the same body for every URL. */
function mockFetch(body: string, ok = true) {
  return vi.fn().mockResolvedValue({
    ok,
    text: () => Promise.resolve(body),
  });
}

/**
 * GID-aware mock: routes fetch calls by the `gid=` URL parameter.
 * Calls whose URL does not match any key in `gidMap` receive `fallback`.
 */
function mockFetchByGid(gidMap: Record<string, string>, fallback = "") {
  return vi.fn().mockImplementation((url: string) => {
    const gidMatch = String(url).match(/[?&]gid=(\d+)/);
    const gid = gidMatch ? gidMatch[1] : "default";
    const body = Object.prototype.hasOwnProperty.call(gidMap, gid)
      ? gidMap[gid]
      : fallback;
    return Promise.resolve({ ok: true, text: () => Promise.resolve(body) });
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

describe("getRestaurantNutrition — GID-based tab routing", () => {
  it("infers a description only by selecting an existing restaurant menu item", async () => {
    vi.stubGlobal("fetch", mockFetch(buildGvizPayload("McDonald's", [
      { menu_item: "Big Mac", sodium_mg: 1000, potassium_mg: 200, phosphorus_mg: 100, calories: 500, protein_g: 25 },
      { menu_item: "Apple Slices", sodium_mg: 0, potassium_mg: 30, phosphorus_mg: 5, calories: 15, protein_g: 0 },
    ])));
    vi.mocked(inferRestaurantMenuItem).mockResolvedValueOnce("Big Mac");
    const result = await getRestaurantNutrition("McDonald's", "the burger with two patties and special sauce");
    expect(result.found && result.menu_item).toBe("Big Mac");
    expect(inferRestaurantMenuItem).toHaveBeenCalledWith("McDonald's", "the burger with two patties and special sauce", ["Big Mac", "Apple Slices"]);
  });
  it("returns Taco Bell nutrition from the Taco Bell GID tab", async () => {
    // This is the core regression test for the Crispy Potato Soft Taco bug:
    // the app was silently fetching the default (McDonald's) tab because the
    // gviz API ignores an invalid sheet=TabName parameter.
    // The fix: use gid=1610936027 to reach the Taco Bell tab directly.
    vi.stubGlobal("fetch", mockFetchByGid({
      [GIDS["Taco Bell"]]: buildGvizPayload("Taco Bell", [
        { menu_item: "Crispy Potato Soft Taco", sodium_mg: 520, potassium_mg: 500, phosphorus_mg: 180, calories: 270, protein_g: 6 },
        { menu_item: "Crunchy Taco",             sodium_mg: 310, potassium_mg: 190, phosphorus_mg: 120, calories: 170, protein_g: 8 },
      ]),
    }));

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

  it("returns Chipotle nutrition from the Chipotle GID tab", async () => {
    vi.stubGlobal("fetch", mockFetchByGid({
      [GIDS["Chipotle"]]: buildGvizPayload("Chipotle", [
        { menu_item: "Chicken Bowl", sodium_mg: 1060, potassium_mg: 820, phosphorus_mg: 470, calories: 650, protein_g: 47 },
        { menu_item: "Veggie",       sodium_mg: 850,  potassium_mg: 700, phosphorus_mg: 400, calories: 500, protein_g: 22 },
      ]),
    }));

    const result = await getRestaurantNutrition("Chipotle", "Chicken Bowl");
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.restaurant).toBe("Chipotle");
      expect(result.calories).toBe(650);
      expect(result.sodium_mg).toBe(1060);
    }
  });

  it("returns Chick-fil-A nutrition from the Chick-fil-A GID tab", async () => {
    vi.stubGlobal("fetch", mockFetchByGid({
      [GIDS["Chick-fil-A"]]: buildGvizPayload("Chick-fil-A", [
        { menu_item: "Chick-fil-A Chicken Sandwich", sodium_mg: 1350, potassium_mg: 490, phosphorus_mg: 340, calories: 440, protein_g: 28 },
      ]),
    }));

    const result = await getRestaurantNutrition("Chick-fil-A", "Chicken Sandwich");
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.restaurant).toBe("Chick-fil-A");
      expect(result.sodium_mg).toBe(1350);
    }
  });

  it("McDonald's lookup uses the McDonald's GID tab and returns correct data", async () => {
    vi.stubGlobal("fetch", mockFetchByGid({
      [GIDS["McDonald's"]]: buildGvizPayload("McDonald's", [
        { menu_item: "Big Mac", sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
      ]),
    }));

    const result = await getRestaurantNutrition("McDonalds", "Big Mac");
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.restaurant).toBe("McDonald's");
      expect(result.sodium_mg).toBe(1040);
      expect(result.calories).toBe(550);
    }
  });

  it("returns not-found when the chain's GID tab returns empty rows", async () => {
    // Bojangles tab has no rows yet — lookup must return not-found (honest AI fallback),
    // not cross-contaminate from another chain's data.
    vi.stubGlobal("fetch", mockFetch(buildEmptyGvizPayload()));

    const result = await getRestaurantNutrition("Bojangles", "Chicken Biscuit");
    expect(result.found).toBe(false);
  });

  it("returns not-found immediately for an unrecognized restaurant (no fetch needed)", async () => {
    // No fetch stub — if fetch were called it would throw and fail the test.
    const result = await getRestaurantNutrition("Unknown Diner", "Mystery Burger");
    expect(result.found).toBe(false);
  });

  it("returns not-found when the item score is below the match threshold", async () => {
    vi.stubGlobal("fetch", mockFetchByGid({
      [GIDS["Subway"]]: buildGvizPayload("Subway", [
        { menu_item: "Turkey Breast 6 Inch", sodium_mg: 460, potassium_mg: 230, phosphorus_mg: 170, calories: 280, protein_g: 18 },
      ]),
    }));

    // "Pizza" has no token overlap with "Turkey Breast 6 Inch"
    const result = await getRestaurantNutrition("Subway", "Pizza");
    expect(result.found).toBe(false);
  });

  it("accepts 'taco bell' (lowercase, no space) as an alias", async () => {
    vi.stubGlobal("fetch", mockFetchByGid({
      [GIDS["Taco Bell"]]: buildGvizPayload("Taco Bell", [
        { menu_item: "Crunchy Taco", sodium_mg: 310, potassium_mg: 190, phosphorus_mg: 120, calories: 170, protein_g: 8 },
      ]),
    }));

    const result = await getRestaurantNutrition("tacobell", "Crunchy Taco");
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.restaurant).toBe("Taco Bell");
    }
  });
});

describe("getRestaurantNutrition — data_source single source of truth", () => {
  it("returns data_source: 'sheet' for a fully-official row", async () => {
    vi.stubGlobal("fetch", mockFetchByGid({
      [GIDS["McDonald's"]]: buildGvizPayload("McDonald's", [
        { menu_item: "Big Mac", sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
      ]),
    }));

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
    // validateSheetColumns now fetches the McDonald's GID tab as the representative.
    // A simple mockFetch returning the same body for any URL works fine here.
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
  it("logs a warning for every registered chain whose GID tab has 0 rows", async () => {
    // McDonald's GID (2108602743) returns real data — used for both the column
    // check AND the McDonald's row-count check.
    // All other chain GIDs return empty — their row-count checks should warn.
    const mcData = buildGvizPayload("McDonald's", [
      { menu_item: "Big Mac", sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
    ]);
    const emptyData = buildEmptyGvizPayload(true); // empty rows but valid columns

    vi.stubGlobal("fetch", mockFetchByGid(
      { [GIDS["McDonald's"]]: mcData },
      emptyData  // fallback: all other GIDs return empty
    ));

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

    // Taco Bell has 0 rows (empty tab) — must produce a warning
    const tbWarn = warnSpy.mock.calls.find(
      ([m]) => typeof m === "object" && m !== null && (m as Record<string, unknown>)["restaurant"] === "Taco Bell"
    );
    expect(tbWarn).toBeDefined();

    // Chipotle also has 0 rows — must produce a warning
    const chipotleWarn = warnSpy.mock.calls.find(
      ([m]) => typeof m === "object" && m !== null && (m as Record<string, unknown>)["restaurant"] === "Chipotle"
    );
    expect(chipotleWarn).toBeDefined();
  });

  it("logs only info (no row-count warnings) when all chain GID tabs have data", async () => {
    // Return a non-empty payload for any GID fetch — every chain will have 1+ rows.
    // validateSheetColumns also calls fetch (McDonald's GID) — same mock works.
    const anyData = buildGvizPayload("McDonald's", [
      { menu_item: "Big Mac", sodium_mg: 1040, potassium_mg: 510, phosphorus_mg: 400, calories: 550, protein_g: 25 },
    ]);
    vi.stubGlobal("fetch", mockFetch(anyData));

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
    // All GID fetches return this same payload (columns missing, but has 1 row
    // so row-count checks don't also warn — keeps the column test isolated).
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
