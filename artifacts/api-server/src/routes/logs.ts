import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { dailyLogsTable, loggedFoodsTable, nutrientThresholdsTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { resolveFoodNutrition } from "../lib/foodNutrition";
import {
  validateAndRespond,
  GetDailyLogsResponseSchema,
  CreateDailyLogResponseSchema,
} from "../lib/responseValidation";

const router: IRouter = Router();

const LoggedFoodSchema = z.object({
  meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]),
  food_name: z.string().min(1).max(100),
  serving_label: z.string().max(200).nullable().optional(),
  servings: z.number().positive().optional(),
  calories: z.number().min(0).optional(),
  protein_g: z.number().min(0).optional(),
  potassium_mg: z.number().min(0).optional(),
  sodium_mg: z.number().min(0).optional(),
  phosphorus_mg: z.number().min(0).optional(),
  fluid_ml: z.number().min(0).optional(),
});

const CreateDailyLogSchema = z.object({
  log_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  foods: z.array(LoggedFoodSchema).min(1),
});

function calculateNutrientTotals(foods: Array<typeof loggedFoodsTable.$inferSelect>) {
  return foods.reduce(
    (sum, item) => ({
      calories: sum.calories + Number(item.calories ?? 0),
      protein_g: sum.protein_g + Number(item.protein_g ?? 0),
      potassium_mg: sum.potassium_mg + Number(item.potassium_mg ?? 0),
      sodium_mg: sum.sodium_mg + Number(item.sodium_mg ?? 0),
      phosphorus_mg: sum.phosphorus_mg + Number(item.phosphorus_mg ?? 0),
      fluid_ml: sum.fluid_ml + Number(item.fluid_ml ?? 0),
    }),
    { calories: 0, protein_g: 0, potassium_mg: 0, sodium_mg: 0, phosphorus_mg: 0, fluid_ml: 0 }
  );
}

router.get("/logs/daily", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const { date } = req.query;

  let query = db
    .select()
    .from(dailyLogsTable)
    .where(eq(dailyLogsTable.user_id, user_id));

  let logs;
  if (date && typeof date === "string") {
    logs = await db
      .select()
      .from(dailyLogsTable)
      .where(and(eq(dailyLogsTable.user_id, user_id), eq(dailyLogsTable.log_date, date)));
  } else {
    logs = await query;
  }

  const logsWithFoods = await Promise.all(
    logs.map(async (log) => {
      const foods = await db
        .select()
        .from(loggedFoodsTable)
        .where(eq(loggedFoodsTable.log_id, log.log_id));
      const foodsWithLabel = foods.map((f) => {
        const label = f.serving_label ?? null;
        return { ...f, serving_label: label };
      });
      const totals = calculateNutrientTotals(foods);
      const totalsAreStale =
        Number(log.total_calories ?? 0) !== totals.calories ||
        Number(log.total_protein_g ?? 0) !== totals.protein_g ||
        Number(log.total_potassium_mg ?? 0) !== totals.potassium_mg ||
        Number(log.total_sodium_mg ?? 0) !== totals.sodium_mg ||
        Number(log.total_phosphorus_mg ?? 0) !== totals.phosphorus_mg ||
        Number(log.total_fluid_ml ?? 0) !== totals.fluid_ml;

      const correctedLog = {
        ...log,
        total_calories: totals.calories,
        total_protein_g: totals.protein_g,
        total_potassium_mg: totals.potassium_mg,
        total_sodium_mg: totals.sodium_mg,
        total_phosphorus_mg: totals.phosphorus_mg,
        total_fluid_ml: totals.fluid_ml,
      };

      if (totalsAreStale) {
        await db
          .update(dailyLogsTable)
          .set({
            total_calories: totals.calories,
            total_protein_g: totals.protein_g,
            total_potassium_mg: totals.potassium_mg,
            total_sodium_mg: totals.sodium_mg,
            total_phosphorus_mg: totals.phosphorus_mg,
            total_fluid_ml: totals.fluid_ml,
            updated_at: new Date(),
          })
          .where(eq(dailyLogsTable.log_id, log.log_id));
      }

      return { ...correctedLog, foods: foodsWithLabel };
    })
  );

  const [thresholds] = await db
    .select()
    .from(nutrientThresholdsTable)
    .where(eq(nutrientThresholdsTable.user_id, user_id))
    .limit(1);

  validateAndRespond(req, res, GetDailyLogsResponseSchema, { logs: logsWithFoods, thresholds: thresholds ?? null });
});

router.post("/logs/daily", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const parse = CreateDailyLogSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const { log_date, foods } = parse.data;

  const resolvedFoods = await Promise.all(foods.map(async (f) => {
    const needsNutrients =
      f.calories == null &&
      f.protein_g == null &&
      f.potassium_mg == null &&
      f.sodium_mg == null &&
      f.phosphorus_mg == null;

    if (needsNutrients) {
      const resolution = await resolveFoodNutrition(f.food_name, f.servings ?? 1);
      if (!resolution.found || !resolution.nutrients) {
        throw new Error(`Reliable USDA nutrient data is unavailable for "${f.food_name}"`);
      }
      return {
        ...f,
        ...resolution.nutrients,
        servings: f.servings ?? 1,
        serving_label: f.serving_label ?? resolution.serving_label,
      };
    }
    return { ...f, serving_label: f.serving_label ?? null };
  })).catch((error: unknown) => {
    res.status(422).json({
      error: error instanceof Error ? error.message : "Reliable USDA nutrient data is unavailable",
    });
    return null;
  });
  if (!resolvedFoods) return;

  const totals = resolvedFoods.reduce(
    (acc, f) => ({
      total_calories: (acc.total_calories ?? 0) + (f.calories ?? 0),
      total_protein_g: (acc.total_protein_g ?? 0) + (f.protein_g ?? 0),
      total_potassium_mg: (acc.total_potassium_mg ?? 0) + (f.potassium_mg ?? 0),
      total_sodium_mg: (acc.total_sodium_mg ?? 0) + (f.sodium_mg ?? 0),
      total_phosphorus_mg: (acc.total_phosphorus_mg ?? 0) + (f.phosphorus_mg ?? 0),
      total_fluid_ml: (acc.total_fluid_ml ?? 0) + (f.fluid_ml ?? 0),
    }),
    {
      total_calories: 0,
      total_protein_g: 0,
      total_potassium_mg: 0,
      total_sodium_mg: 0,
      total_phosphorus_mg: 0,
      total_fluid_ml: 0,
    }
  );

  const [existing] = await db
    .select()
    .from(dailyLogsTable)
    .where(and(eq(dailyLogsTable.user_id, user_id), eq(dailyLogsTable.log_date, log_date)))
    .limit(1);

  let log;
  if (existing) {
    [log] = await db
      .update(dailyLogsTable)
      .set({
        total_calories: (existing.total_calories ?? 0) + totals.total_calories,
        total_protein_g: (existing.total_protein_g ?? 0) + totals.total_protein_g,
        total_potassium_mg: (existing.total_potassium_mg ?? 0) + totals.total_potassium_mg,
        total_sodium_mg: (existing.total_sodium_mg ?? 0) + totals.total_sodium_mg,
        total_phosphorus_mg: (existing.total_phosphorus_mg ?? 0) + totals.total_phosphorus_mg,
        total_fluid_ml: (existing.total_fluid_ml ?? 0) + totals.total_fluid_ml,
        updated_at: new Date(),
      })
      .where(eq(dailyLogsTable.log_id, existing.log_id))
      .returning();
  } else {
    [log] = await db
      .insert(dailyLogsTable)
      .values({ user_id, log_date, ...totals })
      .returning();
  }

  const loggedFoods = await db
    .insert(loggedFoodsTable)
    .values(
      resolvedFoods.map((f) => ({
        log_id: log.log_id,
        meal_type: f.meal_type,
        food_name: f.food_name,
        serving_label: f.serving_label ?? null,
        servings: f.servings ?? null,
        calories: f.calories ?? null,
        protein_g: f.protein_g ?? null,
        potassium_mg: f.potassium_mg ?? null,
        sodium_mg: f.sodium_mg ?? null,
        phosphorus_mg: f.phosphorus_mg ?? null,
        fluid_ml: f.fluid_ml ?? null,
      }))
    )
    .returning();

  const [thresholds] = await db
    .select()
    .from(nutrientThresholdsTable)
    .where(eq(nutrientThresholdsTable.user_id, user_id))
    .limit(1);

  const warnings: string[] = [];
  if (thresholds) {
    if (thresholds.potassium_mg_max && log.total_potassium_mg! >= thresholds.potassium_mg_max * 0.8) {
      warnings.push(`Potassium at ${Math.round((log.total_potassium_mg! / thresholds.potassium_mg_max) * 100)}% of daily limit`);
    }
    if (thresholds.sodium_mg_max && log.total_sodium_mg! >= thresholds.sodium_mg_max * 0.8) {
      warnings.push(`Sodium at ${Math.round((log.total_sodium_mg! / thresholds.sodium_mg_max) * 100)}% of daily limit`);
    }
    if (thresholds.protein_g_max && log.total_protein_g! >= thresholds.protein_g_max * 0.8) {
      warnings.push(`Protein at ${Math.round((log.total_protein_g! / thresholds.protein_g_max) * 100)}% of daily limit`);
    }
    if (thresholds.phosphorus_mg_max && log.total_phosphorus_mg! >= thresholds.phosphorus_mg_max * 0.8) {
      warnings.push(`Phosphorus at ${Math.round((log.total_phosphorus_mg! / thresholds.phosphorus_mg_max) * 100)}% of daily limit`);
    }
  }

  validateAndRespond(req, res, CreateDailyLogResponseSchema, {
    message: "Food logged successfully",
    log,
    foods: loggedFoods,
    warnings,
    thresholds: thresholds ?? null,
  }, 201);
});

router.delete("/logs/daily/food/:logged_food_id", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const logged_food_id = req.params.logged_food_id as string;

  const result = await db.transaction(async (tx) => {
    const [food] = await tx
      .select()
      .from(loggedFoodsTable)
      .where(eq(loggedFoodsTable.logged_food_id, logged_food_id))
      .limit(1);

    if (!food) return { status: 404 as const };

    const [parentLog] = await tx
      .select()
      .from(dailyLogsTable)
      .where(and(eq(dailyLogsTable.log_id, food.log_id), eq(dailyLogsTable.user_id, user_id)))
      .limit(1);

    if (!parentLog) return { status: 403 as const };

    await tx.delete(loggedFoodsTable).where(eq(loggedFoodsTable.logged_food_id, logged_food_id));

    const remainingFoods = await tx
      .select()
      .from(loggedFoodsTable)
      .where(eq(loggedFoodsTable.log_id, food.log_id));

    const totals = calculateNutrientTotals(remainingFoods);

    const [updatedLog] = await tx
      .update(dailyLogsTable)
      .set({
        total_calories: totals.calories,
        total_protein_g: totals.protein_g,
        total_potassium_mg: totals.potassium_mg,
        total_sodium_mg: totals.sodium_mg,
        total_phosphorus_mg: totals.phosphorus_mg,
        total_fluid_ml: totals.fluid_ml,
        updated_at: new Date(),
      })
      .where(eq(dailyLogsTable.log_id, food.log_id))
      .returning();

    return { status: 200 as const, log: updatedLog };
  });

  if (result.status === 404) {
    res.status(404).json({ error: "Logged food not found" });
    return;
  }
  if (result.status === 403) {
    res.status(403).json({ error: "Not authorized" });
    return;
  }

  res.json({ message: "Food entry removed", log: result.log });
});

export default router;
