import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { db, mealsTable } from "@workspace/db";
import { generateImageBuffer } from "@workspace/integrations-openai-ai-server/image";
import { openai } from "@workspace/integrations-openai-ai-server";
import { requireAuth } from "../middlewares/auth";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const DEFAULT_STORAGE_BUCKET = "meal-images";
const CACHE_TTL_SECONDS = 86_400;
const GENERATION_FAILURE_COOLDOWN_MS = 60_000;
const inFlight = new Map<string, Promise<Buffer>>();
const failedRecently = new Map<string, number>();

interface StorageLocation {
  objectUrl: string;
  readUrl: string;
  headers: Record<string, string>;
}

/** Private Supabase Storage object for a meal; the service key never leaves the server. */
function privateObjectLocation(mealId: string): StorageLocation {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) throw new Error("Supabase Storage is not configured");

  const bucket = process.env.SUPABASE_STORAGE_BUCKET || DEFAULT_STORAGE_BUCKET;
  const base = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object`;
  const objectName = `meal-images/${mealId}.png`;
  return {
    objectUrl: `${base}/${bucket}/${objectName}`,
    readUrl: `${base}/authenticated/${bucket}/${objectName}`,
    headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
  };
}

async function readStoredImage(location: StorageLocation): Promise<Buffer | null> {
  const response = await fetch(location.readUrl, {
    headers: location.headers,
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return null;
  if (response.status === 400) {
    // Storage reports a missing object as a 400 whose body carries a 404 status.
    const body = (await response.json().catch(() => null)) as { statusCode?: string; error?: string } | null;
    if (body?.statusCode === "404" || /not.?found/i.test(body?.error ?? "")) return null;
  }
  if (!response.ok) throw new Error("Could not read stored meal image");
  return Buffer.from(await response.arrayBuffer());
}

async function saveImage(location: StorageLocation, image: Buffer): Promise<void> {
  const response = await fetch(location.objectUrl, {
    method: "POST",
    headers: { ...location.headers, "Content-Type": "image/png", "x-upsert": "true" },
    body: new Uint8Array(image),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error("Could not persist meal image");
}

function makePrompt(meal: {
  meal_name: string;
  ingredients: Array<{ name: string; quantity: number; unit: string }> | null;
  recipe_steps: string[] | null;
}): string {
  const ingredients = (meal.ingredients ?? []).map((item) => item.name).filter(Boolean);
  const preparation = (meal.recipe_steps ?? []).join(" ");
  return `Create a realistic food photograph of exactly one plated dish: "${meal.meal_name}".
The saved meal's ingredients are: ${ingredients.length ? ingredients.join(", ") : "use only the named meal's customary ingredients"}.
Relevant preparation and serving details: ${preparation || "serve as a single finished meal on one plate"}.
Depict this saved meal and only its listed ingredients/preparation. Do not add ANY other foods, side dishes, drinks, garnishes, sauces, or decorative ingredients that are not listed. Show exactly one plated dish, with the main food clearly visible and an ordinary serving style appropriate to the meal.
This is an illustrative generated image, not a guarantee of exact recipe or photographic fidelity.`;
}

async function verifyImage(
  image: Buffer,
  mealName: string,
  ingredientNames: string[],
  preparation: string,
): Promise<{ matches: boolean; reason: string }> {
  const result = await openai.chat.completions.create({
    model: "gpt-4o",
    max_tokens: 250,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You are a conservative food-image quality checker. Compare the actual visible dish with the requested saved meal. Reject only a clear gross mismatch in dish identity, key visible ingredients, or serving style (for example, a different main dish). Do not reject merely because minor details are hard to see. Return JSON only: {\"matches\": boolean, \"reason\": string}.",
      },
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: `data:image/png;base64,${image.toString("base64")}`, detail: "low" },
          },
          {
            type: "text",
            text: `Saved meal: ${mealName}\nKey ingredients: ${ingredientNames.join(", ") || "not specified"}\nPreparation and serving style: ${preparation || "one plated serving"}\nSet "matches" to true unless the image grossly mismatches the named dish, key visible ingredients, or serving style.`,
          },
        ],
      },
    ],
  });

  const text = result.choices[0]?.message?.content;
  if (typeof text !== "string") throw new Error("Meal image verification returned no result");
  const parsed = JSON.parse(text) as { matches?: unknown; reason?: unknown };
  if (typeof parsed.matches !== "boolean") throw new Error("Meal image verification returned invalid data");
  return { matches: parsed.matches, reason: typeof parsed.reason === "string" ? parsed.reason : "" };
}

async function createAndPersistImage(
  meal: NonNullable<Awaited<ReturnType<typeof findOwnedMeal>>>,
  location: StorageLocation,
): Promise<Buffer> {
  const prompt = makePrompt(meal);
  const image = await generateImageBuffer(prompt, "1024x1024", "low");
  if (image.length === 0) throw new Error("Image generation returned an empty image");

  const ingredients = (meal.ingredients ?? []).map((item) => item.name).filter(Boolean);
  const preparation = (meal.recipe_steps ?? []).join(" ");
  const verification = await verifyImage(image, meal.meal_name, ingredients, preparation);
  if (!verification.matches) {
    throw new Error(`Generated image did not match the saved meal: ${verification.reason}`);
  }

  await saveImage(location, image);
  return image;
}

async function findOwnedMeal(mealId: string, userId: string) {
  const [meal] = await db
    .select({
      meal_id: mealsTable.meal_id,
      meal_name: mealsTable.meal_name,
      ingredients: mealsTable.ingredients,
      recipe_steps: mealsTable.recipe_steps,
    })
    .from(mealsTable)
    .where(and(eq(mealsTable.meal_id, mealId), eq(mealsTable.user_id, userId)))
    .limit(1);
  return meal ?? null;
}

// Mount before /meals/:meal_id so the saved-meal detail route cannot capture this path.
router.get("/meals/:meal_id/image", requireAuth, async (req, res) => {
  const mealIdParam = req.params.meal_id;
  const mealId = Array.isArray(mealIdParam) ? mealIdParam[0] : mealIdParam;
  if (!mealId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mealId)) {
    res.status(400).json({ error: "A valid meal ID is required" });
    return;
  }
  const userId = req.user!.user_id;

  try {
    const meal = await findOwnedMeal(mealId, userId);
    if (!meal) {
      res.status(404).json({ error: "Meal not found" });
      return;
    }

    const location = privateObjectLocation(mealId);
    const stored = await readStoredImage(location);
    const image = stored?.length ? stored : await (async () => {
      const previousFailureUntil = failedRecently.get(mealId) ?? 0;
      if (previousFailureUntil > Date.now()) {
        res.setHeader("Retry-After", String(Math.ceil((previousFailureUntil - Date.now()) / 1000)));
        throw new Error("Image generation is temporarily unavailable");
      }

      let pending = inFlight.get(mealId);
      if (!pending) {
        pending = createAndPersistImage(meal, location);
        inFlight.set(mealId, pending);
        void pending.then(
          () => failedRecently.delete(mealId),
          () => failedRecently.set(mealId, Date.now() + GENERATION_FAILURE_COOLDOWN_MS),
        ).finally(() => inFlight.delete(mealId));
      }
      return pending;
    })();

    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Length", String(image.length));
    res.setHeader("Cache-Control", `private, max-age=${CACHE_TTL_SECONDS}, must-revalidate`);
    res.setHeader("Vary", "Authorization");
    res.status(200).send(image);
  } catch (error) {
    logger.error({ err: error, mealId }, "Could not serve saved meal image");
    res.status(502).json({ error: "Meal image is unavailable; no image was served." });
  }
});

export default router;