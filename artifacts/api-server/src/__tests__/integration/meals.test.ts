import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../app.js";
import { db, mealsTable, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { generateMealsWithAI } from "../../lib/ai.js";
import {
  CreateMealResponseSchema,
  GetMealsResponse,
  MealPreferenceResponseSchema,
} from "@workspace/api-zod";

vi.mock("../../lib/ai.js", () => ({
  checkFoodWithAI: vi.fn(),
  checkRestaurantItemWithAI: vi.fn(),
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

const TEST_EMAIL = `meals-integration-${Date.now()}@example.invalid`;

let authToken: string;
let testUserId: string;
let mealId: string;

function expectValidResponse(schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: unknown } } }, body: unknown) {
  const parsed = schema.safeParse(body);
  expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
}

beforeAll(async () => {
  process.env["NODE_ENV"] = "test";
  const res = await request(app)
    .post("/api/auth/register")
    .send({
      username: "Meals Integration User",
      email: TEST_EMAIL,
      password: "test-password-123",
      date_of_birth: "1970-01-15",
      gender: "male",
      height_cm: 175,
      weight_kg: 75,
      ckd_stage: 3,
      dialysis_type: "none",
    });

  if (res.status !== 201) {
    throw new Error(`Test setup failed: registration returned ${res.status}: ${JSON.stringify(res.body)}`);
  }

  authToken = res.body.token as string;
  testUserId = res.body.user.user_id as string;
});

afterAll(async () => {
  if (testUserId) {
    await db.delete(usersTable).where(eq(usersTable.user_id, testUserId));
  }
});

describe("validated meal responses", () => {
  it("returns a valid response for GET /api/meals", async () => {
    const res = await request(app)
      .get("/api/meals")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expectValidResponse(GetMealsResponse, res.body);
    expect(res.body.meals).toEqual([]);
    expect(res.body.count).toBe(0);
    expect(res.body.ai_generated).toBe(false);
  });

  it("returns a valid response for POST /api/meals", async () => {
    const res = await request(app)
      .post("/api/meals")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        meal_name: "Herbed rice bowl",
        meal_type: "lunch",
        cuisine_type: "Mediterranean",
        calories: 420,
        protein_g: 14,
        potassium_mg: 280,
        sodium_mg: 350,
        phosphorus_mg: 190,
        fluid_ml: 100,
        ingredients: [{ name: "rice", quantity: 1, unit: "cup" }],
        recipe_steps: ["Cook the rice.", "Add herbs and serve."],
      });

    expect(res.status).toBe(201);
    expectValidResponse(CreateMealResponseSchema, res.body);
    expect(res.body.message).toBe("Meal created");
    mealId = res.body.meal.meal_id as string;
  });

  it("returns a valid response for GET /api/meals/favorites", async () => {
    const res = await request(app)
      .get("/api/meals/favorites")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expectValidResponse(GetMealsResponse, res.body);
    expect(res.body.meals).toEqual([]);
    expect(res.body.meal_preferences).toEqual([]);
  });

  it("returns a valid response for POST /api/meals/preference", async () => {
    const res = await request(app)
      .post("/api/meals/preference")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ meal_id: mealId, liked: true });

    expect(res.status).toBe(201);
    expectValidResponse(MealPreferenceResponseSchema, res.body);
    expect(res.body.message).toBe("Meal liked");
    expect(res.body.preference.meal_id).toBe(mealId);
  });

  it("includes liked meals in the validated favorites response", async () => {
    const res = await request(app)
      .get("/api/meals/favorites")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expectValidResponse(GetMealsResponse, res.body);
    expect(res.body.meals).toHaveLength(1);
    expect(res.body.meals[0].meal_id).toBe(mealId);
    expect(res.body.meal_preferences).toContainEqual({ meal_id: mealId, liked: true });
  });

  it("returns the latest dislike even after a meal leaves favorites", async () => {
    const disliked = await request(app)
      .post("/api/meals/preference")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ meal_id: mealId, liked: false });
    expect(disliked.status).toBe(201);

    const res = await request(app)
      .get("/api/meals/favorites")
      .set("Authorization", `Bearer ${authToken}`);
    expect(res.status).toBe(200);
    expectValidResponse(GetMealsResponse, res.body);
    expect(res.body.meals).toEqual([]);
    expect(res.body.meal_preferences).toContainEqual({ meal_id: mealId, liked: false });
  });

  it("requires user feedback before regenerating a meal", async () => {
    const res = await request(app)
      .post(`/api/meals/${mealId}/regenerate`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("Tell us what you want changed");
  });

  it("requires a craving before generating a swap", async () => {
    const res = await request(app)
      .post(`/api/meals/${mealId}/swap`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.details[0].message).toContain("Tell us what you are craving");
  });

  it("returns a complete saved week unchanged instead of generating it again", async () => {
    const weekStart = "2030-01-06";
    const mealTypes = ["breakfast", "lunch", "dinner", "snack"] as const;
    const saved = await db
      .insert(mealsTable)
      .values(Array.from({ length: 7 }, (_, day) =>
        mealTypes.map((mealType, slot) => ({
          user_id: testUserId,
          plan_date: `2030-01-${String(6 + day).padStart(2, "0")}`,
          meal_name: `Saved ${mealType} ${day + 1}`,
          meal_type: mealType,
          cuisine_type: `Cuisine ${(day * 4 + slot) % 7}`,
          calories: 300,
          protein_g: 12,
          potassium_mg: 250,
          sodium_mg: 250,
          phosphorus_mg: 175,
          fluid_ml: 100,
          ingredients: [{ name: "rice", quantity: 1, unit: "cup" }],
          recipe_steps: ["Prepare and serve."],
        }))
      ).flat())
      .returning();

    const readRes = await request(app)
      .get(`/api/meals/week?week_start=${weekStart}`)
      .set("Authorization", `Bearer ${authToken}`);
    expect(readRes.status).toBe(200);
    expect(readRes.body.complete).toBe(true);
    expect(readRes.body.meals).toHaveLength(28);

    const generationRes = await request(app)
      .post("/api/meals/generate-week")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ week_start: weekStart });
    expect(generationRes.status).toBe(200);
    expect(generationRes.body.reused).toBe(true);
    expect(generationRes.body.meals.map((meal: { meal_id: string }) => meal.meal_id).sort())
      .toEqual(saved.map((meal) => meal.meal_id).sort());
  });

  it("replaces a saved week only when requested, removing its old favorites", async () => {
    const weekStart = "2030-03-03";
    const original = await db.insert(mealsTable).values({
      user_id: testUserId,
      plan_date: weekStart,
      meal_name: "Old costly dinner",
      meal_type: "dinner",
      ingredients: [{ name: "lobster", quantity: 1, unit: "piece" }],
    }).returning();
    const preference = await request(app).post("/api/meals/preference")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ meal_id: original[0]!.meal_id, liked: true });
    expect(preference.status).toBe(201);

    let number = 0;
    vi.mocked(generateMealsWithAI).mockImplementation(async (_context, mealTypes, options) => [{
      meal_name: `Everyday meal ${++number}`,
      meal_type: mealTypes[0]!,
      cuisine_type: options?.requestedCuisine ?? "American",
      calories: 250,
      protein_g: 5,
      potassium_mg: 100,
      sodium_mg: 100,
      phosphorus_mg: 100,
      fluid_ml: 50,
      ingredients: [{ name: "white rice", quantity: 20, unit: "g" }],
      recipe_steps: ["Cook and serve."],
    }]);
    const response = await request(app).post("/api/meals/generate-week")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ week_start: weekStart, replace_existing: true });
    expect(response.status).toBe(201);
    expect(response.body.meals).toHaveLength(28);
    const calls = vi.mocked(generateMealsWithAI).mock.calls.slice(-24);
    expect(calls.every((call) => call[2]?.ingredientLimits?.length)).toBe(true);
    expect(calls[4]?.[2]?.regenerationFeedback).toContain('"name":"white rice"');
    const names: string[] = response.body.meals.map((meal: { meal_name: string }) => meal.meal_name);
    expect(new Set(names).size).toBe(24);
    expect(Math.max(...names.map((name) => names.filter((other) => other === name).length))).toBe(2);
    expect(response.body.meals.some((meal: { meal_id: string }) => meal.meal_id === original[0]!.meal_id)).toBe(false);
    const oldMeal = await db.select().from(mealsTable).where(eq(mealsTable.meal_id, original[0]!.meal_id));
    expect(oldMeal).toHaveLength(0);
    const favorites = await request(app).get("/api/meals/favorites").set("Authorization", `Bearer ${authToken}`);
    expect(favorites.body.meals.some((meal: { meal_id: string }) => meal.meal_id === original[0]!.meal_id)).toBe(false);
    vi.mocked(generateMealsWithAI).mockReset();
  });

  it("keeps one persisted varied plan when weekly generation requests overlap", async () => {
    let generatedCount = 0;
    vi.mocked(generateMealsWithAI).mockImplementation(async (_context, mealTypes, options) => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return [{
        meal_name: `Concurrent meal ${generatedCount += 1}`,
        meal_type: mealTypes[0]!,
        cuisine_type: options?.requestedCuisine ?? "American",
        calories: 250,
        protein_g: 5,
        potassium_mg: 100,
        sodium_mg: 100,
        phosphorus_mg: 100,
        fluid_ml: 50,
        ingredients: [{ name: "white rice", quantity: 20, unit: "g" }],
        recipe_steps: ["Prepare and serve."],
      }];
    });

    const requestWeek = () => request(app)
      .post("/api/meals/generate-week")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ week_start: "2030-02-03" });
    const [first, second] = await Promise.all([requestWeek(), requestWeek()]);

    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(first.body.meals).toHaveLength(28);
    expect(second.body.meals).toHaveLength(28);
    expect(first.body.meals.map((meal: { meal_id: string }) => meal.meal_id).sort())
      .toEqual(second.body.meals.map((meal: { meal_id: string }) => meal.meal_id).sort());

    const cuisineCounts = (first.body.meals as Array<{ cuisine_type: string }>).reduce<Record<string, number>>(
      (counts: Record<string, number>, meal: { cuisine_type: string }) => {
        counts[meal.cuisine_type] = (counts[meal.cuisine_type] ?? 0) + 1;
        return counts;
      },
      {}
    );
    expect(Object.values(cuisineCounts)).toHaveLength(7);
    expect(Object.values(cuisineCounts).every((count) => count >= 2 && count <= 5)).toBe(true);
    vi.mocked(generateMealsWithAI).mockReset();
  });
});