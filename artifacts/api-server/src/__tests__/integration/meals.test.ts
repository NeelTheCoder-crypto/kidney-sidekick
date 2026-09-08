import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../app.js";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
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
  });

  it("requires user feedback before regenerating a meal", async () => {
    const res = await request(app)
      .post(`/api/meals/${mealId}/regenerate`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("Tell us what you want changed");
  });

  it("requires cuisine and a craving before generating a swap", async () => {
    const res = await request(app)
      .post(`/api/meals/${mealId}/swap`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.details[0].message).toContain("Choose a cuisine");
  });
});