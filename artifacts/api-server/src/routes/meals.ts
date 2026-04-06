import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { mealsTable, mealPreferenceLogsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { generateMealsWithAI } from "../lib/ai";
import { getUserAIContext } from "../lib/userContext";
import { makerCheckerMeal } from "../lib/makerChecker";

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
  const { meal_type, cuisine_type, generate } = req.query;
  const user_id = req.user!.user_id;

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

  const explicitGenerate = generate === "true";
  const shouldGenerate = explicitGenerate || filtered.length === 0;

  if (shouldGenerate) {
    try {
      const context = await getUserAIContext(user_id, false, true);
      if (!context) {
        if (filtered.length > 0) {
          res.json({ meals: filtered, count: filtered.length, ai_generated: false });
          return;
        }
        res.status(400).json({ error: "User profile not found" });
        return;
      }

      const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;

      const typesToGenerate: Array<"breakfast" | "lunch" | "dinner" | "snack"> = meal_type && typeof meal_type === "string"
        ? [meal_type as "breakfast" | "lunch" | "dinner" | "snack"]
        : [...MEAL_TYPES];

      const inserted: Array<Record<string, unknown>> = [];
      for (const mealType of typesToGenerate) {
        try {
          const aiMeals = await generateMealsWithAI(context, [mealType]);
          for (const m of aiMeals) {
            const { meal: checkedMeal, warnings } = await makerCheckerMeal(user_id, m, context.thresholds);
            const [row] = await db
              .insert(mealsTable)
              .values({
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
          console.warn(`[meals] skipped ${mealType}: generation failed`);
        }
      }

      if (inserted.length === 0) throw new Error("All meal types failed to generate");
      res.json({ meals: inserted, count: inserted.length, ai_generated: true });
    } catch (err) {
      console.error("[meals] generation error:", err instanceof Error ? err.message : String(err));
      if (filtered.length > 0) {
        res.json({ meals: filtered, count: filtered.length, ai_generated: false });
      } else {
        res.status(500).json({ error: "AI meal generation failed and no stored meals match. Please try again." });
      }
    }
    return;
  }

  res.json({ meals: filtered, count: filtered.length, ai_generated: false });
});

router.get("/meals/favorites", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const liked = await db
    .select({ meal: mealsTable, timestamp: mealPreferenceLogsTable.timestamp })
    .from(mealPreferenceLogsTable)
    .innerJoin(mealsTable, eq(mealPreferenceLogsTable.meal_id, mealsTable.meal_id))
    .where(eq(mealPreferenceLogsTable.user_id, user_id))
    .orderBy(desc(mealPreferenceLogsTable.timestamp));

  const seen = new Set<string>();
  const favorites = liked.filter((r) => {
    if (seen.has(r.meal.meal_id)) return false;
    seen.add(r.meal.meal_id);
    return true;
  });

  res.json({ favorites: favorites.map((f) => f.meal), count: favorites.length });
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

router.post("/meals/:meal_id/regenerate", requireAuth, async (req, res) => {
  const { meal_id } = req.params;
  const user_id = req.user!.user_id;

  const [existingMeal] = await db
    .select()
    .from(mealsTable)
    .where(eq(mealsTable.meal_id, meal_id))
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

    const { meal: checkedMeal, warnings } = await makerCheckerMeal(user_id, aiMeal, context.thresholds);

    const [newMeal] = await db
      .insert(mealsTable)
      .values({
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
