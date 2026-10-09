import { describe, expect, it } from "vitest";
import {
  buildWeeklyCuisineSchedule,
  buildWeeklyPantry,
  isCompleteMealWeek,
  mealUsesCostlySpecialtyIngredient,
  mealMatchesRequestedCuisine,
  mealUsesExcludedFood,
  mealUsesWeeklyPantryStaple,
  normalizedMealName,
} from "../routes/meals";
import type { MealAIResult } from "../lib/ai";
import { buildMealPrompt, parseGeneratedMeal } from "../lib/ai";
import { assessPortionShare } from "../lib/makerChecker";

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
  it("rejects malformed ingredient quantities instead of storing an unsafe plan", () => {
    const validMeal = mealWith("cauliflower");
    expect(parseGeneratedMeal(JSON.stringify(validMeal))).toMatchObject(validMeal);
    expect(() => parseGeneratedMeal(JSON.stringify({
      ...validMeal,
      ingredients: [{ name: "spice", quantity: "to taste", unit: "tsp" }],
    }))).toThrow();
  });

  it("does not prompt the model to copy blank required strings or quantities", () => {
    const prompt = buildMealPrompt("lunch", {
      ckd_stage: 3,
      weight_kg: 75,
      comorbidities: [],
      thresholds: { sodium_mg_max: 2000 },
    }, { requestedCuisine: "Indian" });
    expect(prompt).not.toContain('"meal_name":""');
    expect(prompt).not.toContain('"unit":""');
    expect(prompt).toContain("No empty strings");
    expect(prompt).toContain('exactly "Indian"');
    expect(() => parseGeneratedMeal(JSON.stringify({
      ...mealWith("rice"),
      ingredients: [{ name: "rice", quantity: 1, unit: "" }],
    }))).toThrow();
  });

  it("builds a shared low-cost pantry that respects food restrictions and cuisine", () => {
    const pantry = buildWeeklyPantry({
      ckd_stage: 3,
      weight_kg: 75,
      comorbidities: ["hypertension"],
      thresholds: { sodium_mg_max: 1800 },
      dietary_restrictions: ["garlic", "corn"],
    }, ["Mexican"]);
    expect(pantry.weeklyPantry).toContain("white rice");
    expect(pantry.weeklyPantry).toContain("cumin");
    expect(pantry.weeklyPantry).not.toContain("garlic");
    expect(pantry.weeklyPantry).not.toContain("corn tortillas");
    expect(pantry.requiredPantryStaples).toContain("white rice");
    expect(pantry.requiredPantryStaples).not.toContain("garlic");
  });

  it("does not recommend shared animal proteins when poultry or all animal foods are excluded", () => {
    const context = {
      ckd_stage: 3,
      weight_kg: 75,
      comorbidities: [],
      thresholds: { sodium_mg_max: 1800 },
    };
    expect(buildWeeklyPantry({ ...context, dietary_restrictions: ["poultry"] }, ["American"]).weeklyPantry)
      .not.toContain("chicken thighs");
    const veganPantry = buildWeeklyPantry({ ...context, dietary_restrictions: ["vegan"] }, ["American"]).weeklyPantry;
    expect(veganPantry).not.toContain("eggs");
    expect(veganPantry).not.toContain("chicken thighs");
  });

  it("instructs recipes to reuse the shared palette without making blanket CKD safety claims", () => {
    const prompt = buildMealPrompt("dinner", {
      ckd_stage: 4,
      weight_kg: 65,
      comorbidities: ["hypertension", "diabetes"],
      thresholds: { sodium_mg_max: 1600 },
    }, {
      weeklyPantry: ["white rice", "cabbage", "cumin"],
      requiredPantryStaples: ["white rice", "cabbage"],
    });
    expect(prompt).toContain("No purchases outside it are allowed");
    expect(prompt).not.toContain("two new grocery items");
    expect(prompt).not.toContain("low-sodium canned tuna");
    expect(prompt).toContain("white rice, cabbage, cumin");
    expect(prompt).toContain("at least one shared staple");
    expect(prompt).toContain("not a claim that the foods are universally safe for CKD");
    expect(prompt).toContain("For hypertension");
    expect(prompt).toContain("For diabetes");
  });

  it("requires a candidate to reuse a shared pantry staple", () => {
    expect(mealUsesWeeklyPantryStaple(mealWith("white rice", "cabbage"), ["white rice", "cabbage"])).toBe(true);
    expect(mealUsesWeeklyPantryStaple(mealWith("salmon", "saffron"), ["white rice", "cabbage"])).toBe(false);
  });

  it("rejects costly one-off ingredients while allowing explicit or cuisine-relevant exceptions", () => {
    expect(mealUsesCostlySpecialtyIngredient(mealWith("truffle oil"), "Italian")).toBe(true);
    expect(mealUsesCostlySpecialtyIngredient(mealWith("pine nuts"), "Italian")).toBe(false);
    expect(mealUsesCostlySpecialtyIngredient(mealWith("saffron"), "Persian")).toBe(false);
    expect(mealUsesCostlySpecialtyIngredient(mealWith("lobster"), "American", "I specifically want lobster")).toBe(false);
    expect(mealUsesCostlySpecialtyIngredient(mealWith("lobster"), "American", "Do not use lobster")).toBe(true);
  });

  it("rates a nutrient-heavy snack portion red even below the whole-day limit", () => {
    const limits = { sodium_mg_max: 2000, potassium_mg_max: 2000 };
    const portion = { calories: 130, sodium_mg: 1160, potassium_mg: 950 };
    const rated = assessPortionShare(portion, limits);
    expect(rated.rating).toBe("Red");
    expect(rated.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining("58% of your daily sodium limit"),
    ]));
    expect(assessPortionShare({ ...portion, sodium_mg: 200, potassium_mg: 200 }, limits).rating).toBe("Green");
    expect(assessPortionShare({ ...portion, sodium_mg: 760, potassium_mg: 200 }, limits).rating).toBe("Yellow");
  });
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

  it("builds a week with four meals per cuisine and no daily cuisine repeats", () => {
    const schedule = buildWeeklyCuisineSchedule(["Mediterranean"]);
    expect(schedule).toHaveLength(7);
    for (const day of schedule) expect(new Set(day).size).toBe(4);
    const counts = schedule.flat().reduce<Record<string, number>>((all, cuisine) => {
      all[cuisine] = (all[cuisine] ?? 0) + 1;
      return all;
    }, {});
    expect(counts["Mediterranean"]).toBe(4);
    expect(Object.values(counts).every((count) => count === 4)).toBe(true);
  });

  it("only treats a week with every required day and meal slot as complete", () => {
    const complete = Array.from({ length: 7 }, (_, day) =>
      ["breakfast", "lunch", "dinner", "snack"].map((meal_type) => ({
        plan_date: `2030-01-${String(6 + day).padStart(2, "0")}`,
        meal_type,
      }))
    ).flat();
    expect(isCompleteMealWeek(complete, "2030-01-06")).toBe(true);
    expect(isCompleteMealWeek(complete.slice(1), "2030-01-06")).toBe(false);
  });
});