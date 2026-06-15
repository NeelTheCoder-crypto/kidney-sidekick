/**
 * Manually maintained schema for the POST /logs/daily 201 response.
 * Orval's zod client only generates response schemas for 200 status codes;
 * this file mirrors CreateDailyLogResponse from openapi.yaml exactly.
 * Keep this in sync with the spec whenever the CreateDailyLogResponse
 * component schema changes.
 */
import * as zod from "zod";

const LoggedFoodSchema = zod.object({
  logged_food_id: zod.string().uuid(),
  log_id: zod.string().uuid(),
  meal_type: zod.enum(["breakfast", "lunch", "dinner", "snack"]),
  food_name: zod.string(),
  serving_label: zod
    .string()
    .nullish()
    .describe('Human-readable serving size description (e.g. "1 cup (240ml)")'),
  servings: zod.number().nullish().describe("Number of servings logged"),
  calories: zod.number().nullish(),
  protein_g: zod.number().nullish(),
  potassium_mg: zod.number().nullish(),
  sodium_mg: zod.number().nullish(),
  phosphorus_mg: zod.number().nullish(),
  fluid_ml: zod.number().nullish(),
  created_at: zod.coerce.date(),
  updated_at: zod.coerce.date(),
});

const DailyLogSchema = zod.object({
  log_id: zod.string().uuid(),
  user_id: zod.string().uuid(),
  log_date: zod.string().describe("Date in YYYY-MM-DD format"),
  total_calories: zod.number().nullish(),
  total_protein_g: zod.number().nullish(),
  total_potassium_mg: zod.number().nullish(),
  total_sodium_mg: zod.number().nullish(),
  total_phosphorus_mg: zod.number().nullish(),
  total_fluid_ml: zod.number().nullish(),
  created_at: zod.coerce.date(),
  updated_at: zod.coerce.date(),
  foods: zod.array(LoggedFoodSchema).optional(),
});

const NutrientThresholdsSchema = zod.object({
  threshold_id: zod.string().uuid(),
  user_id: zod.string().uuid(),
  potassium_mg_max: zod.number().nullish(),
  sodium_mg_max: zod.number().nullish(),
  phosphorus_mg_max: zod.number().nullish(),
  protein_g_max: zod.number().nullish(),
  fluid_ml_max: zod.number().nullish(),
  calories_max: zod.number().nullish(),
});

export const CreateDailyLogResponseSchema = zod.object({
  message: zod.string(),
  log: DailyLogSchema,
  foods: zod.array(LoggedFoodSchema),
  warnings: zod.array(zod.string()),
  thresholds: NutrientThresholdsSchema.nullish(),
});
