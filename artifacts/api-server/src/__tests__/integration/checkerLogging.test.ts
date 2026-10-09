import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import app from "../../app";
import { getRestaurantNutrition } from "../../lib/restaurantDb";
vi.mock("../../lib/restaurantDb", () => ({ getRestaurantNutrition: vi.fn() }));
vi.mock("../../lib/ai", () => ({
  getRestaurantAlternativeWithAI: vi.fn().mockResolvedValue(null),
  checkRestaurantItemWithAI: vi.fn(),
  decomposeFoodForUSDA: vi.fn(),
}));
let token: string;
let userId: string;
const date = "2026-08-17";
beforeAll(async () => {
  const result = await request(app).post("/api/auth/register").send({
    username: "Checker regression", email: `checker-${Date.now()}@example.invalid`,
    password: "test-password-123", date_of_birth: "1970-01-15", gender: "male",
    height_cm: 175, weight_kg: 75, ckd_stage: 3, dialysis_type: "none",
  });
  expect(result.status).toBe(201);
  token = result.body.token;
  userId = result.body.user.user_id;
});
afterAll(async () => { if (userId) await db.delete(usersTable).where(eq(usersTable.user_id, userId)); });
describe("checking and logging the displayed nutrition", () => {
  it("still checks an excluded food and logs exactly its checked portion", async () => {
    const exclusion = await request(app).post("/api/preferences/exclusions").set("Authorization", `Bearer ${token}`).send({ food_item: "white rice" });
    expect(exclusion.status).toBe(201);
    const checked = await request(app).post("/api/food/check").set("Authorization", `Bearer ${token}`).send({ food_name: "white rice", servings: 2 });
    expect(checked.status).toBe(200);
    expect(checked.body.safety_rating).toBe("Red");
    expect(checked.body.warnings.join(" ")).toContain("exclusion list");
    expect(checked.body.nutrient_breakdown).not.toBeNull();
    const logged = await request(app).post("/api/logs/daily").set("Authorization", `Bearer ${token}`).send({
      log_date: date, foods: [{ food_name: checked.body.food_name, meal_type: "lunch", servings: 2,
        serving_label: checked.body.serving_label, ...checked.body.nutrient_breakdown }],
    });
    expect(logged.status).toBe(201);
    const read = await request(app).get(`/api/logs/daily?date=${date}`).set("Authorization", `Bearer ${token}`);
    expect(read.body.logs[0].foods[0]).toMatchObject({
      ...checked.body.nutrient_breakdown, servings: 2, serving_label: checked.body.serving_label,
    });
  });
  it("warns for excluded ingredients in the matched menu item and preserves restaurant values", async () => {
    await request(app).post("/api/preferences/exclusions").set("Authorization", `Bearer ${token}`).send({ food_item: "dairy" });
    vi.mocked(getRestaurantNutrition).mockResolvedValueOnce({
      found: true, restaurant: "Example restaurant", menu_item: "Cheeseburger", serving_size: "1 burger (150g)",
      ingredients: "beef, cheese, bread", allergens: "milk, wheat", calories: 415.25, protein_g: 24,
      sodium_mg: 750, potassium_mg: 310, phosphorus_mg: 175, fluid_ml: 40,
      nutrition_source: "Official Restaurant Database", estimated_fields: [], data_source: "sheet",
    });
    const checked = await request(app).post("/api/food/restaurant-check").set("Authorization", `Bearer ${token}`).send({ restaurant_name: "Example restaurant", menu_item: "cheese burgur" });
    expect(checked.status).toBe(200);
    expect(checked.body.food_name).toBe("Cheeseburger");
    expect(checked.body.safety_rating).toBe("Red");
    expect(checked.body.warnings.join(" ")).toContain("exclusion list");
    expect(checked.body.warnings.join(" ")).toContain('Matched your description to "Cheeseburger"');
    const logged = await request(app).post("/api/logs/daily").set("Authorization", `Bearer ${token}`).send({
      log_date: "2026-08-18", foods: [{ food_name: checked.body.food_name, meal_type: "dinner", servings: 1,
        serving_label: checked.body.serving_label, ...checked.body.nutrient_breakdown }],
    });
    expect(logged.status).toBe(201);
    const read = await request(app).get("/api/logs/daily?date=2026-08-18").set("Authorization", `Bearer ${token}`);
    expect(read.body.logs[0].foods[0]).toMatchObject({ ...checked.body.nutrient_breakdown, serving_label: "1 burger (150g)" });
  });
  it("asks for clarification rather than logging the wrong ambiguous menu item", async () => {
    vi.mocked(getRestaurantNutrition).mockResolvedValueOnce({ found: false, candidates: ["Small Fries", "Large Fries"] });
    const result = await request(app).post("/api/food/restaurant-check").send({ restaurant_name: "Example", menu_item: "fries" });
    expect(result.status).toBe(422);
    expect(result.body.error).toContain("Small Fries");
  });
});
