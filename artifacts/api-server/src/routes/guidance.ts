import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { nutrientThresholdsTable, dailyLogsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { getDailyGuidanceWithAI } from "../lib/ai";
import { getUserAIContext } from "../lib/userContext";
import { validateAndRespond, DailyGuidanceResponseSchema } from "../lib/responseValidation";

const router: IRouter = Router();

const FoodNutrientsSchema = z.object({
  calories:      z.number().nullable().optional(),
  protein_g:     z.number().nullable().optional(),
  potassium_mg:  z.number().nullable().optional(),
  sodium_mg:     z.number().nullable().optional(),
  phosphorus_mg: z.number().nullable().optional(),
  fluid_ml:      z.number().nullable().optional(),
});

const DailyGuidanceRequestSchema = z.object({
  food_name:       z.string().min(1),
  restaurant_name: z.string().nullable().optional(),
  current_rating:  z.enum(["Green", "Yellow", "Red"]),
  food_nutrients:  FoodNutrientsSchema,
});

router.post("/food/daily-guidance", requireAuth, async (req, res) => {
  const parse = DailyGuidanceRequestSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request body", details: parse.error.issues });
    return;
  }

  const { food_name, restaurant_name, current_rating, food_nutrients } = parse.data;
  const userId = req.user!.user_id;
  const today = new Date().toISOString().slice(0, 10);

  const [thresholdRows, todayLogs, aiContext] = await Promise.all([
    db.select().from(nutrientThresholdsTable).where(eq(nutrientThresholdsTable.user_id, userId)).limit(1),
    db.select().from(dailyLogsTable).where(
      and(eq(dailyLogsTable.user_id, userId), eq(dailyLogsTable.log_date, today))
    ).limit(1),
    getUserAIContext(userId, false).catch(() => null),
  ]);

  const thresholds = thresholdRows[0] ?? {};
  const todayTotals = todayLogs[0] ?? {};

  const projected = {
    calories:      (todayTotals.total_calories      ?? 0) + (food_nutrients.calories      ?? 0),
    protein_g:     (todayTotals.total_protein_g     ?? 0) + (food_nutrients.protein_g     ?? 0),
    potassium_mg:  (todayTotals.total_potassium_mg  ?? 0) + (food_nutrients.potassium_mg  ?? 0),
    sodium_mg:     (todayTotals.total_sodium_mg     ?? 0) + (food_nutrients.sodium_mg     ?? 0),
    phosphorus_mg: (todayTotals.total_phosphorus_mg ?? 0) + (food_nutrients.phosphorus_mg ?? 0),
    fluid_ml:      (todayTotals.total_fluid_ml      ?? 0) + (food_nutrients.fluid_ml      ?? 0),
  };

  const remaining = {
    potassium_mg:  thresholds.potassium_mg_max  != null ? Math.max(0, Math.round(thresholds.potassium_mg_max  - projected.potassium_mg))             : null,
    sodium_mg:     thresholds.sodium_mg_max     != null ? Math.max(0, Math.round(thresholds.sodium_mg_max     - projected.sodium_mg))                 : null,
    phosphorus_mg: thresholds.phosphorus_mg_max != null ? Math.max(0, Math.round(thresholds.phosphorus_mg_max - projected.phosphorus_mg))             : null,
    protein_g:     thresholds.protein_g_max     != null ? Math.max(0, Math.round((thresholds.protein_g_max    - projected.protein_g) * 10) / 10)      : null,
    fluid_ml:      thresholds.fluid_ml_max      != null ? Math.max(0, Math.round(thresholds.fluid_ml_max      - projected.fluid_ml))                  : null,
    calories:      null as number | null,
  };

  try {
    const aiResult = await getDailyGuidanceWithAI({
      food_name,
      restaurant_name: restaurant_name ?? null,
      current_rating,
      food_nutrients,
      projected,
      thresholds: {
        potassium_mg_max:  thresholds.potassium_mg_max  ?? null,
        sodium_mg_max:     thresholds.sodium_mg_max     ?? null,
        protein_g_max:     thresholds.protein_g_max     ?? null,
        phosphorus_mg_max: thresholds.phosphorus_mg_max ?? null,
        fluid_ml_max:      thresholds.fluid_ml_max      ?? null,
      },
      remaining,
      aiContext,
    });

    validateAndRespond(req, res, DailyGuidanceResponseSchema, {
      ...aiResult,
      remaining_daily_budget: remaining,
    });
  } catch (err) {
    req.log.error({ err }, "Daily guidance AI call failed");
    res.status(500).json({ error: "Could not generate guidance. Please try again." });
  }
});

export default router;
