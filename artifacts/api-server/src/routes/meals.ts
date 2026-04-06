import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { mealsTable, mealPreferenceLogsTable } from "@workspace/db";
import { eq, desc, and } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { generateMealsWithAI } from "../lib/ai";
import { getUserAIContext } from "../lib/userContext";
import { makerCheckerMeal } from "../lib/makerChecker";

const router: IRouter = Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
  const { meal_type, cuisine_type, generate, date } = req.query;
  const user_id = req.user!.user_id;

  const planDate = (typeof date === "string" && DATE_RE.test(date))
    ? date
    : new Date().toISOString().slice(0, 10);

  const whereClauses = [
    eq(mealsTable.user_id, user_id),
    eq(mealsTable.plan_date, planDate),
  ];
  if (meal_type && typeof meal_type === "string") {
    const meals = await db
      .select()
      .from(mealsTable)
      .where(and(...whereClauses))
      .orderBy(desc(mealsTable.created_at));

    let filtered = meals.filter((m) => m.meal_type === meal_type);
    if (cuisine_type && typeof cuisine_type === "string") {
      filtered = filtered.filter((m) => m.cuisine_type?.toLowerCase() === cuisine_type.toLowerCase());
    }
    const explicitGenerate = generate === "true";
    const shouldGenerate = explicitGenerate || filtered.length === 0;

    if (shouldGenerate) {
      const result = await generateForDate(user_id, planDate, meal_type as "breakfast" | "lunch" | "dinner" | "snack");
      if (result.success) {
        res.json({ meals: result.meals, count: result.meals.length, ai_generated: true, plan_date: planDate });
      } else if (filtered.length > 0) {
        res.json({ meals: filtered, count: filtered.length, ai_generated: false, plan_date: planDate });
      } else {
        res.status(500).json({ error: result.error ?? "AI meal generation failed. Please try again." });
      }
      return;
    }

    res.json({ meals: filtered, count: filtered.length, ai_generated: false, plan_date: planDate });
    return;
  }

  const meals = await db
    .select()
    .from(mealsTable)
    .where(and(...whereClauses))
    .orderBy(desc(mealsTable.created_at));

  let filtered = meals;
  if (cuisine_type && typeof cuisine_type === "string") {
    filtered = filtered.filter((m) => m.cuisine_type?.toLowerCase() === cuisine_type.toLowerCase());
  }

  const explicitGenerate = generate === "true";
  const shouldGenerate = explicitGenerate || filtered.length === 0;

  if (shouldGenerate) {
    const result = await generateForDate(user_id, planDate);
    if (result.success) {
      res.json({ meals: result.meals, count: result.meals.length, ai_generated: true, plan_date: planDate });
    } else if (filtered.length > 0) {
      res.json({ meals: filtered, count: filtered.length, ai_generated: false, plan_date: planDate });
    } else {
      res.status(500).json({ error: result.error ?? "AI meal generation failed. Please try again." });
    }
    return;
  }

  res.json({ meals: filtered, count: filtered.length, ai_generated: false, plan_date: planDate });
});

async function generateForDate(
  user_id: string,
  planDate: string,
  singleMealType?: "breakfast" | "lunch" | "dinner" | "snack"
): Promise<{ success: true; meals: Record<string, unknown>[] } | { success: false; error: string }> {
  try {
    const context = await getUserAIContext(user_id, false, true);
    if (!context) {
      return { success: false, error: "User profile not found" };
    }

    const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;
    const typesToGenerate = singleMealType ? [singleMealType] : [...MEAL_TYPES];

    const inserted: Array<Record<string, unknown>> = [];
    for (const mealType of typesToGenerate) {
      try {
        const aiMeals = await generateMealsWithAI(context, [mealType]);
        for (const m of aiMeals) {
          const mealInput = m as unknown as { meal_name: string; [key: string]: unknown };
          const { meal: checkedMeal, warnings } = await makerCheckerMeal(user_id, mealInput, context.thresholds);
          const [row] = await db
            .insert(mealsTable)
            .values({
              user_id,
              plan_date: planDate,
              meal_name: m.meal_name,
              meal_type: m.meal_type,
              cuisine_type: m.cuisine_type,
              calories: m.calories,
              protein_g: m.protein_g,
              potassium_mg: m.potassium_mg,
              sodium_mg: m.sodium_mg,
              phosphorus_mg: m.phosphorus_mg,
              fluid_ml: m.fluid_ml,
              ingredients: m.ingredients,
              recipe_steps: m.recipe_steps,
            })
            .returning();
          inserted.push({ ...row, checker_warnings: warnings, review_needed: checkedMeal.review_needed });
        }
      } catch {
        console.warn(`[meals] skipped ${mealType} for ${planDate}: generation failed`);
      }
    }

    if (inserted.length === 0) {
      return { success: false, error: "All meal types failed to generate" };
    }
    return { success: true, meals: inserted };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[meals] generateForDate error:", msg);
    return { success: false, error: msg };
  }
}

router.get("/meals/favorites", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const allPrefs = await db
    .select({
      meal: mealsTable,
      liked: mealPreferenceLogsTable.liked,
      timestamp: mealPreferenceLogsTable.timestamp,
    })
    .from(mealPreferenceLogsTable)
    .innerJoin(mealsTable, eq(mealPreferenceLogsTable.meal_id, mealsTable.meal_id))
    .where(eq(mealPreferenceLogsTable.user_id, user_id))
    .orderBy(desc(mealPreferenceLogsTable.timestamp));

  const latestByMeal = new Map<string, { meal: typeof allPrefs[0]["meal"]; liked: boolean }>();
  for (const row of allPrefs) {
    if (!latestByMeal.has(row.meal.meal_id)) {
      latestByMeal.set(row.meal.meal_id, { meal: row.meal, liked: row.liked });
    }
  }

  const favorites = Array.from(latestByMeal.values())
    .filter((r) => r.liked)
    .map((r) => r.meal);

  res.json({ favorites, count: favorites.length });
});

router.get("/meals/:meal_id", requireAuth, async (req, res) => {
  const meal_id = String(req.params["meal_id"]);
  const user_id = req.user!.user_id;

  const [meal] = await db
    .select()
    .from(mealsTable)
    .where(and(eq(mealsTable.meal_id, meal_id), eq(mealsTable.user_id, user_id)))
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

  const user_id = req.user!.user_id;
  const planDate = new Date().toISOString().slice(0, 10);

  const [meal] = await db
    .insert(mealsTable)
    .values({ user_id, plan_date: planDate, ...parse.data })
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

  const [meal] = await db
    .select({ meal_id: mealsTable.meal_id })
    .from(mealsTable)
    .where(and(eq(mealsTable.meal_id, meal_id), eq(mealsTable.user_id, user_id)))
    .limit(1);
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

const SwapMealSchema = z.object({
  replacement_meal_id: z.string().uuid().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

router.post("/meals/:meal_id/swap", requireAuth, async (req, res) => {
  const meal_id = String(req.params["meal_id"]);
  const user_id = req.user!.user_id;

  const parse = SwapMealSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const [existingMeal] = await db
    .select()
    .from(mealsTable)
    .where(and(eq(mealsTable.meal_id, meal_id), eq(mealsTable.user_id, user_id)))
    .limit(1);

  if (!existingMeal) {
    res.status(404).json({ error: "Meal not found" });
    return;
  }

  const targetDate = parse.data.date ?? existingMeal.plan_date ?? new Date().toISOString().slice(0, 10);

  if (parse.data.replacement_meal_id) {
    const repId = parse.data.replacement_meal_id;
    const [repMeal] = await db
      .select()
      .from(mealsTable)
      .where(and(eq(mealsTable.meal_id, repId), eq(mealsTable.user_id, user_id)))
      .limit(1);
    if (!repMeal) {
      res.status(404).json({ error: "Replacement meal not found" });
      return;
    }

    const [newMeal] = await db
      .insert(mealsTable)
      .values({
        user_id,
        plan_date: targetDate,
        meal_name: repMeal.meal_name,
        meal_type: existingMeal.meal_type,
        cuisine_type: repMeal.cuisine_type,
        calories: repMeal.calories,
        protein_g: repMeal.protein_g,
        potassium_mg: repMeal.potassium_mg,
        sodium_mg: repMeal.sodium_mg,
        phosphorus_mg: repMeal.phosphorus_mg,
        fluid_ml: repMeal.fluid_ml,
        ingredients: repMeal.ingredients,
        recipe_steps: repMeal.recipe_steps,
      })
      .returning();

    await db.delete(mealsTable).where(eq(mealsTable.meal_id, meal_id));

    res.status(201).json({ message: "Meal swapped with favorite", meal: newMeal, replaced_meal_id: meal_id });
    return;
  }

  const context = await getUserAIContext(user_id, false, true);
  if (!context) {
    res.status(400).json({ error: "User profile not found" });
    return;
  }

  try {
    const aiMeals = await generateMealsWithAI(context, [existingMeal.meal_type]);
    const aiMeal = aiMeals[0];
    if (!aiMeal) {
      res.status(500).json({ error: "AI meal generation produced no result" });
      return;
    }

    const { meal: checkedMeal, warnings } = await makerCheckerMeal(user_id, aiMeal as unknown as { meal_name: string; [key: string]: unknown }, context.thresholds);

    const [newMeal] = await db
      .insert(mealsTable)
      .values({
        user_id,
        plan_date: targetDate,
        meal_name: aiMeal.meal_name,
        meal_type: aiMeal.meal_type,
        cuisine_type: aiMeal.cuisine_type,
        calories: aiMeal.calories,
        protein_g: aiMeal.protein_g,
        potassium_mg: aiMeal.potassium_mg,
        sodium_mg: aiMeal.sodium_mg,
        phosphorus_mg: aiMeal.phosphorus_mg,
        fluid_ml: aiMeal.fluid_ml,
        ingredients: aiMeal.ingredients,
        recipe_steps: aiMeal.recipe_steps,
      })
      .returning();

    await db.delete(mealsTable).where(eq(mealsTable.meal_id, meal_id));

    res.status(201).json({
      message: "Meal swapped with AI-generated replacement",
      meal: { ...newMeal, checker_warnings: warnings, review_needed: checkedMeal.review_needed },
      replaced_meal_id: meal_id,
    });
  } catch {
    res.status(500).json({ error: "AI meal generation failed. Please try again." });
  }
});

router.post("/meals/:meal_id/regenerate", requireAuth, async (req, res) => {
  const meal_id = String(req.params["meal_id"]);
  const user_id = req.user!.user_id;

  const [existingMeal] = await db
    .select()
    .from(mealsTable)
    .where(and(eq(mealsTable.meal_id, meal_id), eq(mealsTable.user_id, user_id)))
    .limit(1);

  if (!existingMeal) {
    res.status(404).json({ error: "Meal not found" });
    return;
  }

  const context = await getUserAIContext(user_id, false, true);
  if (!context) {
    res.status(400).json({ error: "User profile not found" });
    return;
  }

  try {
    const aiMeals = await generateMealsWithAI(context, [existingMeal.meal_type]);
    const aiMeal = aiMeals[0];
    if (!aiMeal) {
      res.status(500).json({ error: "AI meal generation produced no result" });
      return;
    }

    const { meal: checkedMeal, warnings } = await makerCheckerMeal(user_id, aiMeal as unknown as { meal_name: string; [key: string]: unknown }, context.thresholds);

    const [newMeal] = await db
      .insert(mealsTable)
      .values({
        user_id,
        plan_date: existingMeal.plan_date,
        meal_name: aiMeal.meal_name,
        meal_type: aiMeal.meal_type,
        cuisine_type: aiMeal.cuisine_type,
        calories: aiMeal.calories,
        protein_g: aiMeal.protein_g,
        potassium_mg: aiMeal.potassium_mg,
        sodium_mg: aiMeal.sodium_mg,
        phosphorus_mg: aiMeal.phosphorus_mg,
        fluid_ml: aiMeal.fluid_ml,
        ingredients: aiMeal.ingredients,
        recipe_steps: aiMeal.recipe_steps,
      })
      .returning();

    await db.delete(mealsTable).where(eq(mealsTable.meal_id, meal_id));

    res.status(201).json({
      message: "Meal regenerated",
      meal: { ...newMeal, checker_warnings: warnings, review_needed: checkedMeal.review_needed },
      replaced_meal_id: meal_id,
    });
  } catch {
    res.status(500).json({ error: "AI meal generation failed. Please try again." });
  }
});

export default router;
