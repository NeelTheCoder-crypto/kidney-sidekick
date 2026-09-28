import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchUSDAFood: vi.fn(),
  scaleUSDANutrients: vi.fn(),
  lookupMealNutrients: vi.fn(),
  decomposeFoodForUSDA: vi.fn(),
}));

vi.mock("../../lib/usda.js", () => ({
  searchUSDAFood: mocks.searchUSDAFood,
  scaleUSDANutrients: mocks.scaleUSDANutrients,
  lookupMealNutrients: mocks.lookupMealNutrients,
  computeBaseRating: vi.fn((nutrients: { sodium_mg: number }) =>
    nutrients.sodium_mg > 600 ? "Yellow" : "Green"
  ),
}));

vi.mock("../../lib/ai.js", () => ({
  decomposeFoodForUSDA: mocks.decomposeFoodForUSDA,
}));

import { resolveFoodNutrition } from "../../lib/foodNutrition.js";

const {
  searchUSDAFood,
  scaleUSDANutrients,
  lookupMealNutrients,
  decomposeFoodForUSDA,
} = mocks;

describe("resolveFoodNutrition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses a direct USDA match and scales it by servings for uncatalogued foods", async () => {
    searchUSDAFood.mockResolvedValue({
      fdcId: 123,
      matchName: "Apples, raw, with skin",
      servingSizeG: null,
      servingLabel: null,
      per100g: {},
    });
    scaleUSDANutrients.mockReturnValue({
      calories: 95,
      protein_g: 0.5,
      potassium_mg: 195,
      sodium_mg: 2,
      phosphorus_mg: 20,
      fluid_ml: 156,
    });

    const result = await resolveFoodNutrition("pear", 2);

    expect(searchUSDAFood).toHaveBeenCalledWith("pear", true);
    expect(scaleUSDANutrients).toHaveBeenCalledWith(expect.any(Object), 100);
    expect(result.data_source).toBe("usda");
    expect(result.nutrients?.calories).toBe(190);
    expect(result.nutrients?.potassium_mg).toBe(390);
    expect(decomposeFoodForUSDA).not.toHaveBeenCalled();
  });

  it("uses the same curated white-rice nutrition on repeated checks instead of variable USDA matches", async () => {
    searchUSDAFood.mockResolvedValue({
      fdcId: 9001,
      matchName: "Rice, white, long-grain, regular, enriched, cooked",
      servingSizeG: 158,
      servingLabel: "1 cup",
      per100g: {},
    });

    const first = await resolveFoodNutrition("white rice", 1);
    const repeated = await resolveFoodNutrition("white rice", 1);
    const doubled = await resolveFoodNutrition("white rice", 2);

    expect(first).toEqual(repeated);
    expect(first.data_source).toBe("curated");
    expect(first.nutrition_source).toBe("Curated Food Database");
    expect(first.nutrients).toMatchObject({
      calories: 103,
      protein_g: 2.1,
      potassium_mg: 21,
      sodium_mg: 0,
      phosphorus_mg: 34,
    });
    expect(doubled.nutrients?.phosphorus_mg).toBe(68);
    expect(searchUSDAFood).not.toHaveBeenCalled();
    expect(decomposeFoodForUSDA).not.toHaveBeenCalled();
  });

  it("uses AI only for component weights and sums USDA ingredient nutrients", async () => {
    searchUSDAFood.mockResolvedValue(null);
    decomposeFoodForUSDA.mockResolvedValue({
      serving_label: "1 hamburger (220g)",
      total_weight_g: 220,
      portion_guidance: "One hamburger.",
      ingredients: [
        { ingredient: "Hamburger bun, plain", amount_g: 70 },
        { ingredient: "Beef, ground, 80% lean, cooked", amount_g: 120 },
        { ingredient: "Cheese, cheddar", amount_g: 20 },
        { ingredient: "Lettuce, raw", amount_g: 10 },
      ],
    });
    lookupMealNutrients.mockResolvedValue({
      calories: 410,
      protein_g: 24,
      potassium_mg: 420,
      sodium_mg: 680,
      phosphorus_mg: 245,
      fluid_ml: 90,
      usda_coverage: 1,
      usda_weight_coverage: 1,
      ingredients_detail: [
        { from_usda: true, usda_match: "Rolls, hamburger", amount_g: 70 },
        { from_usda: true, usda_match: "Ground beef, cooked", amount_g: 120 },
      ],
    });

    const result = await resolveFoodNutrition("hamburger", 1);

    expect(decomposeFoodForUSDA).toHaveBeenCalledWith("hamburger");
    expect(lookupMealNutrients).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ ingredient: "Hamburger bun, plain", amount_g: 70 }),
    ]));
    expect(result.data_source).toBe("usda+ai");
    expect(result.nutrition_source).toBe("USDA Ingredient Estimate");
    expect(result.nutrients?.calories).toBe(410);
    expect(result.base_rating).toBe("Yellow");
  });

  it("does not rate AI-decomposed foods Green even when estimated nutrients are low", async () => {
    searchUSDAFood.mockResolvedValue(null);
    decomposeFoodForUSDA.mockResolvedValue({
      serving_label: "1 bowl",
      total_weight_g: 150,
      portion_guidance: "Estimated serving.",
      ingredients: [{ ingredient: "Plain grain", amount_g: 150 }],
    });
    lookupMealNutrients.mockResolvedValue({
      calories: 120,
      protein_g: 2,
      potassium_mg: 40,
      sodium_mg: 10,
      phosphorus_mg: 30,
      fluid_ml: 80,
      usda_coverage: 1,
      usda_weight_coverage: 1,
      ingredients_detail: [{ from_usda: true, usda_match: "Grain, cooked" }],
    });

    const result = await resolveFoodNutrition("estimated grain bowl", 1);

    expect(result.data_source).toBe("usda+ai");
    expect(result.base_rating).toBe("Yellow");
    expect(result.explanation).toContain("rated at least moderate");
  });

  it("does not borrow serving metadata from a shorter fuzzy food name", async () => {
    searchUSDAFood.mockResolvedValue({
      fdcId: 456,
      matchName: "Apple juice, canned or bottled, unsweetened",
      servingSizeG: 240,
      servingLabel: "1 cup",
      per100g: {},
    });
    scaleUSDANutrients.mockReturnValue({
      calories: 110,
      protein_g: 0.2,
      potassium_mg: 250,
      sodium_mg: 10,
      phosphorus_mg: 17,
      fluid_ml: 220,
    });

    const result = await resolveFoodNutrition("apple juice", 1);

    expect(scaleUSDANutrients).toHaveBeenCalledWith(expect.any(Object), 240);
    expect(result.serving_label).toBe("1 cup");
    expect(result.portion_guidance).toBe("One serving is approximately 240g.");
  });

  it("returns unavailable instead of filling missing nutrients with AI estimates", async () => {
    searchUSDAFood.mockResolvedValue(null);
    decomposeFoodForUSDA.mockResolvedValue({
      serving_label: "1 mystery meal",
      total_weight_g: 300,
      portion_guidance: "",
      ingredients: [
        { ingredient: "Known garnish", amount_g: 10 },
        { ingredient: "Unknown main component", amount_g: 290 },
      ],
    });
    lookupMealNutrients.mockResolvedValue({
      calories: 2,
      protein_g: 0,
      potassium_mg: 5,
      sodium_mg: 1,
      phosphorus_mg: 1,
      fluid_ml: 8,
      usda_coverage: 0.5,
      usda_weight_coverage: 0.03,
      ingredients_detail: [],
    });

    const result = await resolveFoodNutrition("mystery meal", 1);

    expect(result.found).toBe(false);
    expect(result.data_source).toBe("unavailable");
    expect(result.nutrients).toBeNull();
  });
});