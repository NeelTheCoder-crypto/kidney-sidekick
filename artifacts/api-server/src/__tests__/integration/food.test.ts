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
  it("returns a valid RestaurantCheckResponse for a known restaurant item (unauthenticated)", async () => {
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

  it("returns best_alternative when rating is Yellow", async () => {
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
});
