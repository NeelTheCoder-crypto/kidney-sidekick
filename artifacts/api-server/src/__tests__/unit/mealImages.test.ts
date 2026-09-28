import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dbSelect, eqMock, andMock } = vi.hoisted(() => ({
  dbSelect: vi.fn(),
  eqMock: vi.fn((column: unknown, value: unknown) => ({ column, value })),
  andMock: vi.fn((...conditions: unknown[]) => conditions),
}));

vi.mock("@workspace/db", () => ({
  db: { select: dbSelect },
  mealsTable: {
    meal_id: "meal_id",
    user_id: "user_id",
    meal_name: "meal_name",
    ingredients: "ingredients",
    recipe_steps: "recipe_steps",
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: eqMock,
  and: andMock,
}));

vi.mock("@workspace/integrations-openai-ai-server/image", () => ({
  generateImageBuffer: vi.fn(),
}));

vi.mock("@workspace/integrations-openai-ai-server", () => ({
  openai: {
    chat: {
      completions: {
        create: vi.fn(),
      },
    },
  },
}));

import { generateImageBuffer } from "@workspace/integrations-openai-ai-server/image";
import { openai } from "@workspace/integrations-openai-ai-server";
import { signToken } from "../../middlewares/auth.js";
import mealImagesRouter from "../../routes/meal-images.js";

const ownerId = "00000000-0000-4000-8000-000000000001";
const ownerToken = signToken({ user_id: ownerId, email: "owner@example.invalid" });
const sampleMeal = {
  meal_id: "00000000-0000-4000-8000-000000000010",
  meal_name: "Chicken and rice bowl",
  ingredients: [
    { name: "chicken", quantity: 100, unit: "g" },
    { name: "rice", quantity: 1, unit: "cup" },
  ],
  recipe_steps: ["Cook the chicken and serve with rice."],
};
const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

let app: express.Express;
let privateObjectDirBeforeTest: string | undefined;
let mockFetch: ReturnType<typeof vi.fn>;
let whereConditions: unknown;

function setMealQueryResult(meals: typeof sampleMeal[] | []) {
  dbSelect.mockImplementation(() => ({
    from: () => ({
      where: (conditions: unknown) => {
        whereConditions = conditions;
        return { limit: async () => meals };
      },
    }),
  }));
}

function setupFetch(options: { headStatus?: number } = {}) {
  mockFetch = vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/object-storage/signed-object-url")) {
      const body = JSON.parse(String(init?.body)) as { method: string };
      return new Response(JSON.stringify({ signed_url: `https://storage.test/${body.method}` }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url === "https://storage.test/HEAD") {
      return new Response(null, { status: options.headStatus ?? 200 });
    }
    if (url === "https://storage.test/GET") {
      return new Response(pngBytes, { status: 200, headers: { "Content-Type": "image/png" } });
    }
    if (url === "https://storage.test/PUT") {
      return new Response(null, { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  });
  vi.stubGlobal("fetch", mockFetch);
}

beforeEach(() => {
  app = express();
  app.use(mealImagesRouter);
  privateObjectDirBeforeTest = process.env.PRIVATE_OBJECT_DIR;
  process.env.PRIVATE_OBJECT_DIR = "/test-bucket/private";
  whereConditions = undefined;
  dbSelect.mockReset();
  eqMock.mockClear();
  andMock.mockClear();
  vi.mocked(generateImageBuffer).mockReset();
  vi.mocked(openai.chat.completions.create).mockReset();
  setupFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (privateObjectDirBeforeTest === undefined) delete process.env.PRIVATE_OBJECT_DIR;
  else process.env.PRIVATE_OBJECT_DIR = privateObjectDirBeforeTest;
});

describe("GET /meals/:meal_id/image", () => {
  it("requires authentication before querying meal ownership", async () => {
    const response = await request(app).get(`/meals/${sampleMeal.meal_id}/image`);

    expect(response.status).toBe(401);
    expect(dbSelect).not.toHaveBeenCalled();
    expect(generateImageBuffer).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing or foreign-owned meal", async () => {
    setMealQueryResult([]);

    const response = await request(app)
      .get(`/meals/${sampleMeal.meal_id}/image`)
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(response.status).toBe(404);
    expect(generateImageBuffer).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(eqMock).toHaveBeenCalledWith("user_id", ownerId);
    expect(whereConditions).toBeDefined();
  });

  it("serves a stored private PNG without generating or verifying again", async () => {
    setMealQueryResult([sampleMeal]);

    const response = await request(app)
      .get(`/meals/${sampleMeal.meal_id}/image`)
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("image/png");
    expect(response.headers["cache-control"]).toBe("private, max-age=86400, must-revalidate");
    expect(response.headers.vary).toBe("Authorization");
    expect(response.body).toEqual(pngBytes);
    expect(generateImageBuffer).not.toHaveBeenCalled();
    expect(openai.chat.completions.create).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });

  it("fails closed on a gross image mismatch and does not store or return the image", async () => {
    setMealQueryResult([sampleMeal]);
    setupFetch({ headStatus: 404 });
    vi.mocked(generateImageBuffer).mockResolvedValue(pngBytes);
    vi.mocked(openai.chat.completions.create).mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ matches: false, reason: "Different main dish" }) } }],
    } as Awaited<ReturnType<typeof openai.chat.completions.create>>);

    const response = await request(app)
      .get(`/meals/${sampleMeal.meal_id}/image`)
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(response.status).toBe(502);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body.error).toMatch(/no image was served/i);
    expect(mockFetch).not.toHaveBeenCalledWith("https://storage.test/PUT", expect.anything());
  });

  it("returns a non-200 fallback response when image generation fails", async () => {
    setMealQueryResult([sampleMeal]);
    setupFetch({ headStatus: 404 });
    vi.mocked(generateImageBuffer).mockRejectedValue(new Error("generation failed"));

    const response = await request(app)
      .get(`/meals/${sampleMeal.meal_id}/image`)
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(response.status).toBe(502);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body.error).toMatch(/no image was served/i);
    expect(openai.chat.completions.create).not.toHaveBeenCalled();
  });
});