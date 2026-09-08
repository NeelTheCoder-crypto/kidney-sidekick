import { describe, expect, it } from "vitest";
import { mealMatchesRequestedCuisine, mealUsesExcludedFood, normalizedMealName } from "../routes/meals";
import type { MealAIResult } from "../lib/ai";

function mealWith(...ingredients: string[]): MealAIResult {
  return {
    meal_name: "Test meal",
    meal_type: "dinner",
    cuisine_type: "Test",
    calories: 400,
    protein_g: 15,
    potassium_mg: 300,
    sodium_mg: 300,
    phosphorus_mg: 200,
    fluid_ml: 100,
    ingredients: ingredients.map((name) => ({ name, quantity: 1, unit: "serving" })),
    recipe_steps: ["Prepare and serve."],
  };
}

describe("meal safety validation", () => {
  it("normalizes cosmetic meal-name differences for duplicate detection", () => {
    expect(normalizedMealName("  Herb-Roasted Chicken! ")).toBe("herb roasted chicken");
    expect(normalizedMealName("Herb roasted chicken")).toBe("herb roasted chicken");
  });

  it("rejects direct food exclusions", () => {
    expect(mealUsesExcludedFood(mealWith("grilled chicken breast", "rice"), ["chicken"])).toBe(true);
  });

  it("rejects hidden derivatives of category exclusions", () => {
    expect(mealUsesExcludedFood(mealWith("whey protein", "berries"), ["dairy"])).toBe(true);
    expect(mealUsesExcludedFood(mealWith("garlic aioli", "cabbage"), ["eggs"])).toBe(true);
  });

  it("accepts ingredients outside the exclusion list", () => {
    expect(mealUsesExcludedFood(mealWith("tofu", "white rice", "cabbage"), ["chicken", "dairy"])).toBe(false);
  });

  it("rejects a generated swap from the wrong cuisine", () => {
    expect(mealMatchesRequestedCuisine({ cuisine_type: "Mediterranean" }, "Indian")).toBe(false);
    expect(mealMatchesRequestedCuisine({ cuisine_type: "Indian" }, "Indian")).toBe(true);
  });
});