import { describe, it, expect, vi, beforeAll } from "vitest";
import request from "supertest";
import app from "../../app.js";
import {
  FoodCheckResponse,
  RestaurantCheckResponse,
} from "@workspace/api-zod";

vi.mock("../../lib/ai.js", () => ({
  checkFoodWithAI: vi.fn(),
  checkRestaurantItemWithAI: vi.fn().mockResolvedValue({
    safety_rating: "Green",
    calories: 350,
    protein_g: 12,
    potassium_mg: 280,
    sodium_mg: 530,
    phosphorus_mg: 180,
    fluid_ml: 20,
    explanation: "This item is relatively low in restricted nutrients for CKD patients.",
    portion_guidance: "Safe to eat in standard portion. Ask for sauce on the side.",
  }),
  getRestaurantAlternativeWithAI: vi.fn(),
  generateMealsWithAI: vi.fn(),
  answerRecipeQuestion: vi.fn(),
  generateInsights: vi.fn(),
  extractLabsFromImage: vi.fn(),
  analyzeTrendsWithAI: vi.fn(),
  adjustThresholdsForLab: vi.fn(),
  generateShoppingList: vi.fn(),
  transcribeAudio: vi.fn(),
}));

vi.mock("../../lib/makerChecker.js", () => ({
  makerCheckerFoodCheck: vi.fn().mockResolvedValue({ rating: "Green", warnings: [] }),
  makerCheckerMeal: vi.fn(),
}));

// Default: DB returns not-found so existing tests exercise the AI path unchanged.
// Individual tests override this mock for DB-specific coverage.
vi.mock("../../lib/restaurantDb.js", () => ({
  getRestaurantNutrition: vi.fn().mockResolvedValue({ found: false }),
}));

vi.mock("../../lib/foodNutrition.js", () => ({
  resolveFoodNutrition: vi.fn(async (foodName: string, servings: number) => {
    if (foodName.includes("pangolin")) {
      return {
        found: false,
        food_name: foodName,
        servings,
        serving_label: null,
        nutrients: null,
        base_rating: "Yellow",
        nutrition_source: "Unavailable",
        data_source: "unavailable",
        explanation: `Reliable USDA nutrient data could not be found for "${foodName}".`,
        portion_guidance: "Try a more specific food description or consult your renal dietitian.",
      };
    }
    const multiplier = servings ?? 1;
    return {
      found: true,
      food_name: foodName,
      servings: multiplier,
      serving_label: "1 serving (100g)",
      nutrients: {
        calories: 52 * multiplier,
        protein_g: 0.3 * multiplier,
        potassium_mg: 107 * multiplier,
        sodium_mg: 1 * multiplier,
        phosphorus_mg: 11 * multiplier,
        fluid_ml: 86 * multiplier,
      },
      base_rating: "Green",
      nutrition_source: "USDA FoodData Central",
      data_source: "usda",
      explanation: "Nutrients are calculated from USDA FoodData Central.",
      portion_guidance: "One serving is approximately 100g.",
    };
  }),
}));

beforeAll(() => {
  process.env["NODE_ENV"] = "test";
});

describe("POST /api/food/check", () => {
  it("returns a valid FoodCheckResponse for a known food (unauthenticated)", async () => {
    const res = await request(app)
      .post("/api/food/check")
      .send({ food_name: "apple", servings: 1 });

    expect(res.status).toBe(200);

    const parsed = FoodCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.food_name).toBe("apple");
    expect(["Green", "Yellow", "Red"]).toContain(res.body.safety_rating);
    expect(res.body.nutrient_breakdown).toBeTruthy();
    expect(typeof res.body.explanation).toBe("string");
    expect(Array.isArray(res.body.warnings)).toBe(true);
    expect(res.body.data_source).toBe("usda");
    expect(res.body.nutrition_source).toBe("USDA FoodData Central");
  });

  it("returns a valid FoodCheckResponse for an unknown food (unauthenticated, no AI context)", async () => {
    const res = await request(app)
      .post("/api/food/check")
      .send({ food_name: "pangolin_stew_ckd_test_unknown_food", servings: 1 });

    expect(res.status).toBe(200);

    const parsed = FoodCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.safety_rating).toBe("Yellow");
    expect(res.body.personalized).toBe(false);
    expect(res.body.data_source).toBe("unavailable");
  });

  it("returns a valid FoodCheckResponse for multiple servings", async () => {
    const res = await request(app)
      .post("/api/food/check")
      .send({ food_name: "blueberry", servings: 2, meal_type: "breakfast" });

    expect(res.status).toBe(200);

    const parsed = FoodCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.servings).toBe(2);
    expect(res.body.meal_type).toBe("breakfast");
    expect(res.body.nutrient_breakdown.calories).toBe(104);
  });

  it("returns summed USDA ingredient nutrition for a composite food", async () => {
    const { resolveFoodNutrition } = await import("../../lib/foodNutrition.js");
    vi.mocked(resolveFoodNutrition).mockResolvedValueOnce({
      found: true,
      food_name: "hamburger",
      servings: 1,
      serving_label: "1 hamburger (220g)",
      nutrients: {
        calories: 410,
        protein_g: 24,
        potassium_mg: 420,
        sodium_mg: 680,
        phosphorus_mg: 245,
        fluid_ml: 90,
      },
      base_rating: "Yellow",
      nutrition_source: "USDA Ingredient Estimate",
      data_source: "usda+ai",
      explanation: "AI identified ingredients; nutrients were summed from USDA matches.",
      portion_guidance: "One hamburger.",
    });

    const res = await request(app).post("/api/food/check").send({ food_name: "hamburger", servings: 1 });

    expect(res.status).toBe(200);
    expect(res.body.data_source).toBe("usda+ai");
    expect(res.body.ai_generated).toBe(true);
    expect(res.body.nutrient_breakdown.calories).toBe(410);
  });

  it("returns 400 for missing food_name", async () => {
    const res = await request(app)
      .post("/api/food/check")
      .send({ servings: 1 });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it("returns 400 for empty food_name", async () => {
    const res = await request(app)
      .post("/api/food/check")
      .send({ food_name: "", servings: 1 });

    expect(res.status).toBe(400);
  });

  it("returns 400 for negative servings", async () => {
    const res = await request(app)
      .post("/api/food/check")
      .send({ food_name: "apple", servings: -1 });

    expect(res.status).toBe(400);
  });
});

describe("POST /api/food/restaurant-check", () => {
  it("returns a valid RestaurantCheckResponse for a known restaurant item (unauthenticated, AI path)", async () => {
    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "Chick-fil-A", menu_item: "Grilled Nuggets" });

    expect(res.status).toBe(200);

    const parsed = RestaurantCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.food_name).toBe("Grilled Nuggets");
    expect(res.body.restaurant_name).toBe("Chick-fil-A");
    expect(["Green", "Yellow", "Red"]).toContain(res.body.safety_rating);
    expect(typeof res.body.ai_generated).toBe("boolean");
    expect(Array.isArray(res.body.warnings)).toBe(true);
  });

  it("returns 400 for missing restaurant_name", async () => {
    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ menu_item: "Grilled Nuggets" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it("returns 400 for missing menu_item", async () => {
    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "Chick-fil-A" });

    expect(res.status).toBe(400);
  });

  it("returns best_alternative when rating is Yellow (AI path)", async () => {
    const { checkRestaurantItemWithAI, getRestaurantAlternativeWithAI } = await import("../../lib/ai.js");

    vi.mocked(checkRestaurantItemWithAI).mockResolvedValueOnce({
      safety_rating: "Yellow",
      calories: 800,
      protein_g: 30,
      potassium_mg: 900,
      sodium_mg: 1200,
      phosphorus_mg: 500,
      fluid_ml: 30,
      explanation: "High in phosphorus; eat in moderation.",
      portion_guidance: "Order a half-portion and avoid the sauce.",
    });

    vi.mocked(getRestaurantAlternativeWithAI).mockResolvedValueOnce({
      item_name: "Grilled Chicken Sandwich",
      reason: "Lower in phosphorus and potassium.",
      potassium_mg: 400,
      sodium_mg: 700,
      phosphorus_mg: 200,
      protein_g: 28,
      calories: 500,
    });

    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "Chick-fil-A", menu_item: "Spicy Deluxe" });

    expect(res.status).toBe(200);

    const parsed = RestaurantCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.safety_rating).toBe("Yellow");
    expect(res.body.best_alternative).not.toBeNull();
    expect(typeof res.body.best_alternative.item_name).toBe("string");
  });

  it("returns official nutrition data and skips AI when all required nutrients are in DB", async () => {
    const { getRestaurantNutrition } = await import("../../lib/restaurantDb.js");
    const { checkRestaurantItemWithAI } = await import("../../lib/ai.js");

    vi.mocked(getRestaurantNutrition).mockResolvedValueOnce({
      found: true,
      restaurant: "McDonald's",
      menu_item: "Big Mac",
      serving_size: "1 sandwich (198g)",
      calories: 550,
      protein_g: 25,
      carbohydrates_g: 46,
      fat_g: 30,
      sodium_mg: 1010,
      potassium_mg: 400,
      phosphorus_mg: 260,
      fluid_ml: null,
      nutrition_source: "Official Restaurant Database",
      estimated_fields: [],
      data_source: "sheet",
    });

    const aiSpy = vi.mocked(checkRestaurantItemWithAI);
    const callsBefore = aiSpy.mock.calls.length;

    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "McDonald's", menu_item: "Big Mac" });

    expect(res.status).toBe(200);

    const parsed = RestaurantCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    // AI should NOT have been called — all required nutrients are present in DB
    expect(aiSpy.mock.calls.length).toBe(callsBefore);

    expect(res.body.ai_generated).toBe(false);
    expect(res.body.nutrition_source).toBe("Official Restaurant Database");
    expect(res.body.data_source).toBe("sheet");
    expect(res.body.nutrient_breakdown.sodium_mg).toBe(1010);
    expect(res.body.nutrient_breakdown.potassium_mg).toBe(400);
    expect(res.body.nutrient_breakdown.phosphorus_mg).toBe(260);
  });

  it("fills in missing nutrients from AI when DB row is partial", async () => {
    const { getRestaurantNutrition } = await import("../../lib/restaurantDb.js");
    const { checkRestaurantItemWithAI } = await import("../../lib/ai.js");

    // Partial row: missing protein_g
    vi.mocked(getRestaurantNutrition).mockResolvedValueOnce({
      found: true,
      restaurant: "McDonald's",
      menu_item: "McDouble",
      serving_size: "1 sandwich (177g)",
      calories: 400,
      protein_g: null,   // missing — AI should fill
      carbohydrates_g: 35,
      fat_g: 20,
      sodium_mg: 850,
      potassium_mg: 330,
      phosphorus_mg: 230,
      fluid_ml: null,
      nutrition_source: "Official + AI Estimated Nutrients",
      estimated_fields: ["protein_g"],
      data_source: "sheet+ai",
    });

    vi.mocked(checkRestaurantItemWithAI).mockResolvedValueOnce({
      safety_rating: "Yellow",
      calories: 400,
      protein_g: 22,
      potassium_mg: 330,
      sodium_mg: 850,
      phosphorus_mg: 230,
      fluid_ml: 0,
      explanation: "AI-filled explanation.",
      portion_guidance: "AI-filled guidance.",
    });

    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "McDonald's", menu_item: "McDouble" });

    expect(res.status).toBe(200);

    const parsed = RestaurantCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.nutrition_source).toBe("Official + AI Estimated Nutrients");
    expect(res.body.ai_generated).toBe(true);
    expect(res.body.data_source).toBe("sheet+ai");
    // Official DB values must not be overwritten
    expect(res.body.nutrient_breakdown.sodium_mg).toBe(850);
    expect(res.body.nutrient_breakdown.potassium_mg).toBe(330);
    // AI-filled value should be present
    expect(res.body.nutrient_breakdown.protein_g).toBe(22);
  });

  it("falls back to full AI workflow when DB partial row and AI fill fails", async () => {
    const { getRestaurantNutrition } = await import("../../lib/restaurantDb.js");
    const { checkRestaurantItemWithAI } = await import("../../lib/ai.js");

    // DB row is missing a required nutrient
    vi.mocked(getRestaurantNutrition).mockResolvedValueOnce({
      found: true,
      restaurant: "McDonald's",
      menu_item: "Quarter Pounder",
      serving_size: null,
      calories: 520,
      protein_g: null,   // missing
      carbohydrates_g: null,
      fat_g: null,
      sodium_mg: 1110,
      potassium_mg: null, // also missing
      phosphorus_mg: null, // also missing
      fluid_ml: null,
      nutrition_source: "Official + AI Estimated Nutrients",
      estimated_fields: ["protein_g", "potassium_mg", "phosphorus_mg"],
      data_source: "sheet+ai",
    });

    // First call: AI fill attempt — simulate failure
    vi.mocked(checkRestaurantItemWithAI)
      .mockRejectedValueOnce(new Error("AI timeout"))
      // Second call: full AI fallback
      .mockResolvedValueOnce({
        safety_rating: "Yellow",
        calories: 520,
        protein_g: 30,
        potassium_mg: 500,
        sodium_mg: 1110,
        phosphorus_mg: 270,
        fluid_ml: 0,
        explanation: "AI fallback explanation.",
        portion_guidance: "AI fallback guidance.",
      });

    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "McDonald's", menu_item: "Quarter Pounder" });

    expect(res.status).toBe(200);

    const parsed = RestaurantCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    // Falls back to AI — nutrition_source is AI Estimated
    expect(res.body.nutrition_source).toBe("AI Estimated");
    expect(res.body.ai_generated).toBe(true);
  });

  it("falls back to full AI workflow when DB partial row is missing calories/protein and AI fill fails", async () => {
    const { getRestaurantNutrition } = await import("../../lib/restaurantDb.js");
    const { checkRestaurantItemWithAI } = await import("../../lib/ai.js");

    // DB row has rating nutrients but missing calories and protein
    vi.mocked(getRestaurantNutrition).mockResolvedValueOnce({
      found: true,
      restaurant: "McDonald's",
      menu_item: "Filet-O-Fish",
      serving_size: null,
      calories: null,    // missing
      protein_g: null,   // missing
      carbohydrates_g: null,
      fat_g: null,
      sodium_mg: 560,
      potassium_mg: 230,
      phosphorus_mg: 190,
      fluid_ml: null,
      nutrition_source: "Official + AI Estimated Nutrients",
      estimated_fields: ["calories", "protein_g"],
      data_source: "sheet+ai",
    });

    // AI fill attempt fails
    vi.mocked(checkRestaurantItemWithAI)
      .mockRejectedValueOnce(new Error("AI unavailable"))
      // Full AI fallback succeeds
      .mockResolvedValueOnce({
        safety_rating: "Green",
        calories: 390,
        protein_g: 15,
        potassium_mg: 230,
        sodium_mg: 560,
        phosphorus_mg: 190,
        fluid_ml: 0,
        explanation: "Fallback explanation.",
        portion_guidance: "Fallback guidance.",
      });

    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "McDonald's", menu_item: "Filet-O-Fish" });

    expect(res.status).toBe(200);

    const parsed = RestaurantCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    // Must fall back to full AI — not the partial DB path
    expect(res.body.nutrition_source).toBe("AI Estimated");
    expect(res.body.ai_generated).toBe(true);
    // Full nutrient set should be present from AI fallback
    expect(res.body.nutrient_breakdown.calories).toBe(390);
    expect(res.body.nutrient_breakdown.protein_g).toBe(15);
  });

  it("generates sodium/potassium/phosphorus warnings for unauthenticated DB-hit with high nutrients", async () => {
    const { getRestaurantNutrition } = await import("../../lib/restaurantDb.js");

    // All required nutrients present, sodium and phosphorus well above 50% of typical daily limits
    vi.mocked(getRestaurantNutrition).mockResolvedValueOnce({
      found: true,
      restaurant: "Taco Bell",
      menu_item: "Crunchwrap Supreme",
      serving_size: "1 item (254g)",
      calories: 530,
      protein_g: 17,
      carbohydrates_g: 71,
      fat_g: 21,
      sodium_mg: 1370,   // >50% of 2300mg daily limit
      potassium_mg: 380,
      phosphorus_mg: 490, // >50% of 900mg daily limit
      fluid_ml: null,
      nutrition_source: "Official Restaurant Database",
      estimated_fields: [],
      data_source: "sheet",
    });

    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "Taco Bell", menu_item: "Crunchwrap Supreme" });
      // no Authorization header — unauthenticated

    expect(res.status).toBe(200);

    const parsed = RestaurantCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.nutrition_source).toBe("Official Restaurant Database");
    expect(res.body.ai_generated).toBe(false);
    // At least one warning should have been generated for the high nutrient values
    expect(Array.isArray(res.body.warnings)).toBe(true);
    expect(res.body.warnings.length).toBeGreaterThan(0);
    // Specifically sodium and phosphorus should trigger warnings
    const warningText = res.body.warnings.join(" ").toLowerCase();
    expect(warningText).toMatch(/sodium|phosphorus/);
  });

  it("falls back to full AI workflow when restaurant is not in the DB", async () => {
    // Default mock returns { found: false } — already set at top of describe block
    const res = await request(app)
      .post("/api/food/restaurant-check")
      .send({ restaurant_name: "Wendy's", menu_item: "Baconator" });

    expect(res.status).toBe(200);

    const parsed = RestaurantCheckResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.nutrition_source).toBe("AI Estimated");
    expect(res.body.ai_generated).toBe(true);
  });
});
