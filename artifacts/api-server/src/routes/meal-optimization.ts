import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { nutrientThresholdsTable, dailyLogsTable, loggedFoodsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { getMealOptimizationWithAI } from "../lib/ai";
import { getUserAIContext } from "../lib/userContext";
import { validateAndRespond, MealOptimizationResponseSchema } from "../lib/responseValidation";
import {
  computeMealTarget,
  detectMealSlot,
  futureMealSlots,
  computeDynamicFutureMealTargets,
  aggregateNutrients,
  MEAL_LABELS,
  type MealSlot,
} from "../lib/mealTargets";

const router: IRouter = Router();

const MealOptimizationRequestSchema = z.object({
  food_name:       z.string().min(1),
  restaurant_name: z.string().nullable().optional(),
  current_rating:  z.enum(["Green", "Yellow", "Red"]),
  food_nutrients: z.object({
    calories:      z.number().nullable().optional(),
    protein_g:     z.number().nullable().optional(),
    potassium_mg:  z.number().nullable().optional(),
    sodium_mg:     z.number().nullable().optional(),
    phosphorus_mg: z.number().nullable().optional(),
    fluid_ml:      z.number().nullable().optional(),
  }),
  meal_slot: z.enum(["breakfast", "lunch", "dinner", "snack"]).optional(),
});

router.post("/food/meal-optimization", requireAuth, async (req, res) => {
  const parse = MealOptimizationRequestSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request body", details: parse.error.issues });
    return;
  }

  const { food_name, restaurant_name, current_rating, food_nutrients } = parse.data;
  const meal_slot: MealSlot = parse.data.meal_slot ?? detectMealSlot();
  const meal_slot_label      = MEAL_LABELS[meal_slot];
  const userId               = req.user!.user_id;
  const today                = new Date().toISOString().slice(0, 10);

  const [thresholdRows, todayLogs, aiContext] = await Promise.all([
    db.select().from(nutrientThresholdsTable)
      .where(eq(nutrientThresholdsTable.user_id, userId)).limit(1),
    db.select().from(dailyLogsTable)
      .where(and(eq(dailyLogsTable.user_id, userId), eq(dailyLogsTable.log_date, today))).limit(1),
    getUserAIContext(userId, false).catch(() => null),
  ]);

  const thresholds = thresholdRows[0] ?? {};
  const todayLog   = todayLogs[0];

  const slotFoods = todayLog
    ? await db.select().from(loggedFoodsTable).where(
        and(
          eq(loggedFoodsTable.log_id, todayLog.log_id),
          eq(loggedFoodsTable.meal_type, meal_slot)
        )
      )
    : [];

  const meal_slot_consumed = aggregateNutrients(slotFoods);
  const meal_slot_target   = computeMealTarget(thresholds, meal_slot);

  const daily_projected = {
    calories:      (todayLog?.total_calories      ?? 0) + (food_nutrients.calories      ?? 0),
    protein_g:     (todayLog?.total_protein_g     ?? 0) + (food_nutrients.protein_g     ?? 0),
    potassium_mg:  (todayLog?.total_potassium_mg  ?? 0) + (food_nutrients.potassium_mg  ?? 0),
    sodium_mg:     (todayLog?.total_sodium_mg     ?? 0) + (food_nutrients.sodium_mg     ?? 0),
    phosphorus_mg: (todayLog?.total_phosphorus_mg ?? 0) + (food_nutrients.phosphorus_mg ?? 0),
    fluid_ml:      (todayLog?.total_fluid_ml      ?? 0) + (food_nutrients.fluid_ml      ?? 0),
  };

  const remaining_day_budget = {
    calories:      thresholds.calories_max      != null ? Math.max(0, Math.round(thresholds.calories_max       - daily_projected.calories))               : null,
    protein_g:     thresholds.protein_g_max     != null ? Math.max(0, Math.round((thresholds.protein_g_max     - daily_projected.protein_g) * 10) / 10)   : null,
    potassium_mg:  thresholds.potassium_mg_max  != null ? Math.max(0, Math.round(thresholds.potassium_mg_max   - daily_projected.potassium_mg))            : null,
    sodium_mg:     thresholds.sodium_mg_max     != null ? Math.max(0, Math.round(thresholds.sodium_mg_max      - daily_projected.sodium_mg))               : null,
    phosphorus_mg: thresholds.phosphorus_mg_max != null ? Math.max(0, Math.round(thresholds.phosphorus_mg_max  - daily_projected.phosphorus_mg))           : null,
    fluid_ml:      thresholds.fluid_ml_max      != null ? Math.max(0, Math.round(thresholds.fluid_ml_max       - daily_projected.fluid_ml))                : null,
  };

  const future_slots        = futureMealSlots(meal_slot);
  const future_meal_targets = computeDynamicFutureMealTargets(remaining_day_budget, future_slots);

  try {
    const aiResult = await getMealOptimizationWithAI({
      food_name,
      restaurant_name:  restaurant_name ?? null,
      current_rating,
      food_nutrients,
      meal_slot,
      meal_slot_label,
      meal_slot_target,
      meal_slot_consumed,
      daily_thresholds: {
        potassium_mg_max:  thresholds.potassium_mg_max  ?? null,
        sodium_mg_max:     thresholds.sodium_mg_max     ?? null,
        protein_g_max:     thresholds.protein_g_max     ?? null,
        phosphorus_mg_max: thresholds.phosphorus_mg_max ?? null,
        fluid_ml_max:      thresholds.fluid_ml_max      ?? null,
      },
      daily_projected: {
        calories:      daily_projected.calories,
        protein_g:     daily_projected.protein_g,
        potassium_mg:  daily_projected.potassium_mg,
        sodium_mg:     daily_projected.sodium_mg,
        phosphorus_mg: daily_projected.phosphorus_mg,
      },
      remaining_day_budget,
      future_meal_targets,
      aiContext,
    });

    validateAndRespond(req, res, MealOptimizationResponseSchema, {
      meal_slot,
      meal_slot_label,
      meal_slot_target,
      meal_slot_consumed,
      main_concerns:             aiResult.main_concerns,
      meal_modifications:        aiResult.meal_modifications,
      modified_food_name:        aiResult.modified_food_name   ?? null,
      modified_nutrients:        aiResult.modified_nutrients   ?? null,
      estimated_improved_rating: aiResult.estimated_improved_rating ?? null,
      remaining_day_budget,
      future_meal_guidance: future_meal_targets.map((mt) => {
        const aiSugg = aiResult.future_meal_suggestions.find((s) => s.meal_slot === mt.meal_slot);
        return {
          meal_slot:       mt.meal_slot,
          meal_slot_label: mt.meal_slot_label,
          target:          mt.target,
          suggestions:     aiSugg?.suggestions ?? [],
        };
      }),
      explanation: aiResult.explanation,
    });
  } catch (err) {
    req.log.error({ err }, "Meal optimization AI call failed");
    res.status(500).json({ error: "Could not generate meal optimization. Please try again." });
  }
});

export default router;
