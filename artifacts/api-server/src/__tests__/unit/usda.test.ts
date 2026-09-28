import { afterEach, describe, expect, it, vi } from "vitest";
import { searchUSDAFood } from "../../lib/usda.js";

const requiredNutrients = [
  { nutrientId: 1008, value: 130 },
  { nutrientId: 1003, value: 2.7 },
  { nutrientId: 1093, value: 0 },
  { nutrientId: 1092, value: 26 },
  { nutrientId: 1091, value: 43 },
];
const originalApiKey = process.env.USDA_API_KEY;

describe("USDA result ranking", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalApiKey == null) delete process.env.USDA_API_KEY;
    else process.env.USDA_API_KEY = originalApiKey;
  });

  it("breaks equal relevance ties consistently rather than relying on USDA result order", async () => {
    process.env.USDA_API_KEY = "test-key";
    const plainRice = {
      fdcId: 301,
      description: "Rice, white, long-grain, regular, cooked",
      foodNutrients: requiredNutrients,
    };
    const enrichedRice = {
      fdcId: 302,
      description: "Rice, white, long-grain, regular, enriched, cooked",
      foodNutrients: requiredNutrients,
    };
    vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
      const query = new URL(String(input)).searchParams.get("query");
      const foods = query === "rice white"
        ? [plainRice, enrichedRice]
        : [enrichedRice, plainRice];
      return {
        ok: true,
        json: async () => ({ foods }),
      };
    }));

    const firstOrder = await searchUSDAFood("rice white", true);
    const reversedOrder = await searchUSDAFood("rice white cooked", true);

    expect(firstOrder?.matchName).toBe(plainRice.description);
    expect(reversedOrder?.matchName).toBe(plainRice.description);
    expect(firstOrder?.per100g).toEqual(reversedOrder?.per100g);
  });
});