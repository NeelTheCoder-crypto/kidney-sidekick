import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import app from "../../app.js";
import { db, dailyLogsTable, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  GetDailyLogsResponse,
  CreateDailyLogResponseSchema,
} from "@workspace/api-zod";

vi.mock("../../lib/foodNutrition.js", () => ({
  resolveFoodNutrition: vi.fn(async (foodName: string, servings: number) => ({
    found: true,
    food_name: foodName,
    servings,
    serving_label: `1 serving of ${foodName} (100g)`,
    nutrients: {
      calories: 100 * servings,
      protein_g: 5 * servings,
      potassium_mg: 120 * servings,
      sodium_mg: 40 * servings,
      phosphorus_mg: 60 * servings,
      fluid_ml: 70 * servings,
    },
    base_rating: "Green",
    nutrition_source: "USDA FoodData Central",
    data_source: "usda",
    explanation: "USDA",
    portion_guidance: "One serving.",
  })),
}));

const TEST_EMAIL = `ckd-integration-test-${Date.now()}@example.invalid`;
const TEST_PASSWORD = "test-password-123";

let authToken: string;
let testUserId: string;

const TODAY = new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  const res = await request(app)
    .post("/api/auth/register")
    .send({
      username: "CKD Test User",
      email: TEST_EMAIL,
      password: TEST_PASSWORD,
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

describe("GET /api/logs/daily", () => {
  it("returns a valid GetDailyLogsResponse when no logs exist yet", async () => {
    const res = await request(app)
      .get("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);

    const parsed = GetDailyLogsResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(Array.isArray(res.body.logs)).toBe(true);
  });

  it("returns 401 without auth token", async () => {
    const res = await request(app).get("/api/logs/daily");
    expect(res.status).toBe(401);
  });

  it("returns a valid GetDailyLogsResponse filtered by date", async () => {
    const res = await request(app)
      .get(`/api/logs/daily?date=${TODAY}`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);

    const parsed = GetDailyLogsResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
  });
});

describe("POST /api/logs/daily", () => {
  it("returns a valid CreateDailyLogResponse when logging a known food", async () => {
    const res = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        log_date: TODAY,
        foods: [
          {
            meal_type: "breakfast",
            food_name: "apple",
            servings: 1,
          },
        ],
      });

    expect(res.status).toBe(201);

    const parsed = CreateDailyLogResponseSchema.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.message).toBeTruthy();
    expect(res.body.log).toBeTruthy();
    expect(res.body.log.log_date).toBe(TODAY);
    expect(Array.isArray(res.body.foods)).toBe(true);
    expect(res.body.foods).toHaveLength(1);
    expect(res.body.foods[0].food_name).toBe("apple");
    expect(res.body.foods[0].calories).toBe(100);
    expect(res.body.foods[0].serving_label).toContain("apple");
    expect(Array.isArray(res.body.warnings)).toBe(true);
  });

  it("returns a valid CreateDailyLogResponse when logging multiple foods", async () => {
    const res = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        log_date: TODAY,
        foods: [
          { meal_type: "lunch", food_name: "blueberry", servings: 1 },
          { meal_type: "lunch", food_name: "white rice", servings: 1 },
        ],
      });

    expect(res.status).toBe(201);

    const parsed = CreateDailyLogResponseSchema.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.foods).toHaveLength(2);
  });

  it("accumulates totals when logging a second time on the same date", async () => {
    const beforeRes = await request(app)
      .get(`/api/logs/daily?date=${TODAY}`)
      .set("Authorization", `Bearer ${authToken}`);

    const beforeTotal = (beforeRes.body.logs[0]?.total_calories ?? 0) as number;

    const res = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        log_date: TODAY,
        foods: [
          {
            meal_type: "snack",
            food_name: "strawberry",
            servings: 1,
          },
        ],
      });

    expect(res.status).toBe(201);

    const parsed = CreateDailyLogResponseSchema.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.log.total_calories).toBeGreaterThanOrEqual(beforeTotal);
  });

  it("logs foods with explicit nutrient values (bypassing food database)", async () => {
    const res = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        log_date: TODAY,
        foods: [
          {
            meal_type: "dinner",
            food_name: "custom dish",
            calories: 300,
            protein_g: 20,
            potassium_mg: 400,
            sodium_mg: 500,
            phosphorus_mg: 200,
            fluid_ml: 0,
          },
        ],
      });

    expect(res.status).toBe(201);

    const parsed = CreateDailyLogResponseSchema.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
  });

  it("returns 401 without auth token", async () => {
    const res = await request(app)
      .post("/api/logs/daily")
      .send({
        log_date: TODAY,
        foods: [{ meal_type: "breakfast", food_name: "apple" }],
      });

    expect(res.status).toBe(401);
  });

  it("returns 400 for missing log_date", async () => {
    const res = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        foods: [{ meal_type: "breakfast", food_name: "apple" }],
      });

    expect(res.status).toBe(400);
  });

  it("returns 400 for empty foods array", async () => {
    const res = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ log_date: TODAY, foods: [] });

    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid date format", async () => {
    const res = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        log_date: "not-a-date",
        foods: [{ meal_type: "breakfast", food_name: "apple" }],
      });

    expect(res.status).toBe(400);
  });
});

describe("GET /api/logs/daily (after posting)", () => {
  it("returns logged foods in the response with correct schema", async () => {
    const res = await request(app)
      .get(`/api/logs/daily?date=${TODAY}`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);

    const parsed = GetDailyLogsResponse.safeParse(res.body);
    expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);

    expect(res.body.logs.length).toBeGreaterThan(0);
    const log = res.body.logs[0];
    expect(log.log_date).toBe(TODAY);
    expect(Array.isArray(log.foods)).toBe(true);
    expect(log.foods.length).toBeGreaterThan(0);

    const food = log.foods[0];
    expect(typeof food.logged_food_id).toBe("string");
    expect(typeof food.food_name).toBe("string");
    expect(["breakfast", "lunch", "dinner", "snack"]).toContain(food.meal_type);
  });

  it("returns thresholds alongside logs", async () => {
    const res = await request(app)
      .get(`/api/logs/daily?date=${TODAY}`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(res.body.thresholds).not.toBeNull();
    expect(typeof res.body.thresholds.potassium_mg_max).toBe("number");
    expect(typeof res.body.thresholds.sodium_mg_max).toBe("number");
  });
});

describe("DELETE /api/logs/daily/food/:logged_food_id", () => {
  it("repairs previously stale totals when the day is loaded", async () => {
    const repairDate = "2024-02-02";
    const createRes = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        log_date: repairDate,
        foods: [
          {
            meal_type: "dinner",
            food_name: "remaining food",
            calories: 125,
            protein_g: 6,
            potassium_mg: 140,
            sodium_mg: 45,
            phosphorus_mg: 65,
            fluid_ml: 80,
          },
        ],
      });

    expect(createRes.status).toBe(201);
    await db
      .update(dailyLogsTable)
      .set({
        total_calories: 999,
        total_protein_g: 999,
        total_potassium_mg: 999,
        total_sodium_mg: 999,
        total_phosphorus_mg: 999,
        total_fluid_ml: 999,
      })
      .where(eq(dailyLogsTable.log_id, createRes.body.log.log_id));

    const getRes = await request(app)
      .get(`/api/logs/daily?date=${repairDate}`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(getRes.status).toBe(200);
    expect(getRes.body.logs[0]).toMatchObject({
      total_calories: 125,
      total_protein_g: 6,
      total_potassium_mg: 140,
      total_sodium_mg: 45,
      total_phosphorus_mg: 65,
      total_fluid_ml: 80,
    });
  });

  it("removes the food and recalculates every daily nutrient total", async () => {
    const deleteDate = "2024-02-01";
    const createRes = await request(app)
      .post("/api/logs/daily")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        log_date: deleteDate,
        foods: [
          {
            meal_type: "lunch",
            food_name: "food to remove",
            calories: 300,
            protein_g: 20,
            potassium_mg: 400,
            sodium_mg: 500,
            phosphorus_mg: 200,
            fluid_ml: 150,
          },
          {
            meal_type: "lunch",
            food_name: "food to keep",
            calories: 100,
            protein_g: 5,
            potassium_mg: 120,
            sodium_mg: 40,
            phosphorus_mg: 60,
            fluid_ml: 70,
          },
        ],
      });

    expect(createRes.status).toBe(201);
    const foodToRemove = createRes.body.foods.find(
      (food: { food_name: string }) => food.food_name === "food to remove"
    );

    const deleteRes = await request(app)
      .delete(`/api/logs/daily/food/${foodToRemove.logged_food_id}`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(deleteRes.status).toBe(200);

    const getRes = await request(app)
      .get(`/api/logs/daily?date=${deleteDate}`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(getRes.status).toBe(200);
    expect(getRes.body.logs[0].foods.map((food: { food_name: string }) => food.food_name)).toEqual(["food to keep"]);
    expect(getRes.body.logs[0]).toMatchObject({
      total_calories: 100,
      total_protein_g: 5,
      total_potassium_mg: 120,
      total_sodium_mg: 40,
      total_phosphorus_mg: 60,
      total_fluid_ml: 70,
    });
  });
});
