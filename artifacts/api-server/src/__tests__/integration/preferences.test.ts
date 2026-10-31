import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../app.js";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  GetPreferencesResponse,
  PostComorbidityResponseSchema,
  PostExclusionResponseSchema,
  UpdatePreferencesResponse,
  UpdateThresholdsResponse,
} from "@workspace/api-zod";

const TEST_EMAIL = `preferences-integration-${Date.now()}@example.invalid`;

let authToken: string;
let testUserId: string;
let exclusionId: string;

function expectValidResponse(schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: unknown } } }, body: unknown) {
  const parsed = schema.safeParse(body);
  expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
}

beforeAll(async () => {
  process.env["NODE_ENV"] = "test";
  const res = await request(app)
    .post("/api/auth/register")
    .send({
      username: "Preferences Integration User",
      email: TEST_EMAIL,
      password: "test-password-123",
      age: 56,
      gender: "other",
      weight_kg: 70,
      ckd_stage: 4,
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

describe("signup profile", () => {
  it("stores the birth year from the chosen age and no height or birthday", async () => {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.user_id, testUserId));
    expect(user.birth_year).toBe(new Date().getUTCFullYear() - 56);
    expect(user.date_of_birth).toBeNull();
    expect(user.height_cm).toBeNull();
  });
});

describe("validated preference responses", () => {
  it("returns a valid response for GET /api/preferences", async () => {
    const res = await request(app)
      .get("/api/preferences")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expectValidResponse(GetPreferencesResponse, res.body);
    expect(res.body.preferences.diet_type).toBe("normal");
    expect(res.body.thresholds).not.toBeNull();
  });

  it("returns a valid response for POST /api/preferences", async () => {
    const res = await request(app)
      .post("/api/preferences")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        diet_type: "low",
        fluid_limit_ml: 1200,
        top_cuisines: [{ cuisine_name: "Mediterranean", priority_rank: 1 }],
      });

    expect(res.status).toBe(200);
    expectValidResponse(UpdatePreferencesResponse, res.body);
    expect(res.body.preferences.diet_type).toBe("low");
    expect(res.body.preferences.fluid_limit_ml).toBe(1200);
  });

  it("returns a valid response for POST /api/preferences/thresholds", async () => {
    const res = await request(app)
      .post("/api/preferences/thresholds")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        potassium_mg_max: 2200,
        sodium_mg_max: 2000,
        phosphorus_mg_max: 800,
        protein_g_max: 45,
        fluid_ml_max: 1200,
        calories_max: 1900,
      });

    expect(res.status).toBe(200);
    expectValidResponse(UpdateThresholdsResponse, res.body);
    expect(res.body.thresholds.potassium_mg_max).toBe(2200);
    expect(res.body.thresholds.calories_max).toBe(1900);
  });

  it("returns a valid response for POST /api/preferences/exclusions", async () => {
    const res = await request(app)
      .post("/api/preferences/exclusions")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ food_item: "salted chips", reason: "High sodium" });

    expect(res.status).toBe(201);
    expectValidResponse(PostExclusionResponseSchema, res.body);
    expect(res.body.exclusion.food_item).toBe("salted chips");
    exclusionId = res.body.exclusion.exclusion_id as string;
  });

  it("returns a valid response for POST /api/preferences/comorbidities", async () => {
    const res = await request(app)
      .post("/api/preferences/comorbidities")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ comorbidity_name: "Diabetes", severity: "moderate" });

    expect(res.status).toBe(201);
    expectValidResponse(PostComorbidityResponseSchema, res.body);
    expect(res.body.comorbidity.comorbidity_name).toBe("Diabetes");
  });

  it("returns all updated preference data with a valid GET response", async () => {
    const res = await request(app)
      .get("/api/preferences")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expectValidResponse(GetPreferencesResponse, res.body);
    expect(res.body.preferences.diet_type).toBe("low");
    expect(res.body.thresholds.potassium_mg_max).toBe(2200);
    expect(res.body.exclusions.some((item: { exclusion_id: string }) => item.exclusion_id === exclusionId)).toBe(true);
    expect(res.body.comorbidities[0].comorbidity_name).toBe("Diabetes");
  });
});