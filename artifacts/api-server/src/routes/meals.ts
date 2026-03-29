import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { mealsTable, mealPreferenceLogsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

const CreateMealSchema = z.object({
  meal_name: z.string().min(1).max(100),
  meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]),
  cuisine_type: z.string().max(50).optional(),
  calories: z.number().optional(),
  protein_g: z.number().optional(),
  potassium_mg: z.number().optional(),
  sodium_mg: z.number().optional(),
  phosphorus_mg: z.number().optional(),
  fluid_ml: z.number().optional(),
  ingredients: z.array(z.object({
    name: z.string(),
    quantity: z.number(),
    unit: z.string(),
  })).optional(),
  recipe_steps: z.array(z.string()).optional(),
});

const MealPreferenceSchema = z.object({
  meal_id: z.string().uuid(),
  liked: z.boolean(),
});

router.get("/meals", requireAuth, async (req, res) => {
  const { meal_type, cuisine_type } = req.query;

  const meals = await db
    .select()
    .from(mealsTable)
    .orderBy(desc(mealsTable.created_at));

  let filtered = meals;
  if (meal_type && typeof meal_type === "string") {
    filtered = filtered.filter((m) => m.meal_type === meal_type);
  }
  if (cuisine_type && typeof cuisine_type === "string") {
    filtered = filtered.filter((m) => m.cuisine_type?.toLowerCase() === cuisine_type.toLowerCase());
  }

  res.json({ meals: filtered, count: filtered.length });
});

router.get("/meals/:meal_id", requireAuth, async (req, res) => {
  const { meal_id } = req.params;

  const [meal] = await db
    .select()
    .from(mealsTable)
    .where(eq(mealsTable.meal_id, meal_id))
    .limit(1);

  if (!meal) {
    res.status(404).json({ error: "Meal not found" });
    return;
  }

  res.json({ meal });
});

router.post("/meals", requireAuth, async (req, res) => {
  const parse = CreateMealSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const [meal] = await db
    .insert(mealsTable)
    .values(parse.data)
    .returning();

  res.status(201).json({ message: "Meal created", meal });
});

router.post("/meals/preference", requireAuth, async (req, res) => {
  const parse = MealPreferenceSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const user_id = req.user!.user_id;
  const { meal_id, liked } = parse.data;

  const [meal] = await db.select({ meal_id: mealsTable.meal_id }).from(mealsTable).where(eq(mealsTable.meal_id, meal_id)).limit(1);
  if (!meal) {
    res.status(404).json({ error: "Meal not found" });
    return;
  }

  const [pref] = await db
    .insert(mealPreferenceLogsTable)
    .values({ user_id, meal_id, liked })
    .returning();

  res.status(201).json({ message: liked ? "Meal liked" : "Meal disliked", preference: pref });
});

router.get("/meals/favorites", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const liked = await db
    .select({ meal: mealsTable, timestamp: mealPreferenceLogsTable.timestamp })
    .from(mealPreferenceLogsTable)
    .innerJoin(mealsTable, eq(mealPreferenceLogsTable.meal_id, mealsTable.meal_id))
    .where(eq(mealPreferenceLogsTable.user_id, user_id))
    .orderBy(desc(mealPreferenceLogsTable.timestamp));

  const favorites = liked.filter((r) => {
    const latest = liked.find((x) => x.meal.meal_id === r.meal.meal_id);
    return latest === r;
  });

  res.json({ favorites: favorites.map((f) => f.meal), count: favorites.length });
});

export default router;
