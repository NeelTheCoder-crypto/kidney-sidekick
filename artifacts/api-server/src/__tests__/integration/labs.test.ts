import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../app.js";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  GetLabTrendsResponse,
  LabUploadResponseSchema,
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
  interpretLabTrend: vi.fn(),
}));

const TEST_EMAIL = `labs-integration-${Date.now()}@example.invalid`;
const LAB_DATE = "2026-08-29";

let authToken: string;
let testUserId: string;

function expectValidResponse(schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: unknown } } }, body: unknown) {
  const parsed = schema.safeParse(body);
  expect(parsed.success, `Zod parse failed: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
}

beforeAll(async () => {
  process.env["NODE_ENV"] = "test";
  const res = await request(app)
    .post("/api/auth/register")
    .send({
      username: "Labs Integration User",
      email: TEST_EMAIL,
      password: "test-password-123",
      date_of_birth: "1970-01-15",
      gender: "female",
      height_cm: 165,
      weight_kg: 65,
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

describe("validated lab responses", () => {
  it("returns a valid response for POST /api/labs/upload manual entry", async () => {
    const res = await request(app)
      .post("/api/labs/upload")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        lab_date: LAB_DATE,
        lab_type: "potassium",
        value: 4.2,
        unit: "mmol/L",
      });

    expect(res.status).toBe(201);
    expectValidResponse(LabUploadResponseSchema, res.body);
    expect(res.body.ocr_status).toBe("manual");
    expect(res.body.report.lab_type).toBe("potassium");
    expect(res.body.analysis.trend).toBe("stable");
  });

  it("returns a valid response for GET /api/labs/trends", async () => {
    const res = await request(app)
      .get("/api/labs/trends?lab_type=potassium")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expectValidResponse(GetLabTrendsResponse, res.body);
    expect(res.body.count).toBe(1);
    expect(res.body.trends[0].lab_type).toBe("potassium");
    expect(res.body.trends[0].data_points).toHaveLength(1);
  });

  it("shows the latest result when the same lab type is recorded twice on one day", async () => {
    const saved = await request(app)
      .post("/api/labs/upload")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ lab_date: LAB_DATE, lab_type: "potassium", value: 4.8, unit: "mmol/L" });
    expect(saved.status).toBe(201);

    const res = await request(app)
      .get("/api/labs/trends?lab_type=potassium")
      .set("Authorization", `Bearer ${authToken}`);
    expect(res.status).toBe(200);
    expectValidResponse(GetLabTrendsResponse, res.body);
    expect(res.body.trends[0].current_value).toBe(4.8);
    expect(res.body.trends[0].data_points.map((point: { value: number }) => point.value)).toEqual([4.2, 4.8]);
  });

  it("returns an empty valid response for an unrecorded lab type", async () => {
    const res = await request(app)
      .get("/api/labs/trends?lab_type=creatinine")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expectValidResponse(GetLabTrendsResponse, res.body);
    expect(res.body).toEqual({ trends: [], count: 0 });
  });
});