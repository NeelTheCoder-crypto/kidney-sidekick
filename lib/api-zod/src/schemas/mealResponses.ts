/**
 * Manually maintained schemas for meal endpoint 201 responses.
 * Orval only generates Zod schemas for 200 responses; 201 responses need manual schemas.
 * Keep in sync with the corresponding response schemas in openapi.yaml.
 */
import * as zod from "zod";

const MealSchema = zod.object({
  meal_id: zod.string().uuid(),
  user_id: zod.string().uuid().nullish(),
  plan_date: zod.string().nullish(),
  meal_name: zod.string(),
  meal_type: zod.enum(["breakfast", "lunch", "dinner", "snack"]),
  cuisine_type: zod.string().nullish(),
  calories: zod.number().nullish(),
  protein_g: zod.number().nullish(),
  potassium_mg: zod.number().nullish(),
  sodium_mg: zod.number().nullish(),
  phosphorus_mg: zod.number().nullish(),
  fluid_ml: zod.number().nullish(),
  ingredients: zod
    .array(
      zod.object({
        name: zod.string(),
        quantity: zod.number(),
        unit: zod.string(),
      }),
    )
    .nullish(),
  recipe_steps: zod.array(zod.string()).nullish(),
  created_at: zod.coerce.date(),
  updated_at: zod.coerce.date(),
});

export const CreateMealResponseSchema = zod.object({
  message: zod.string(),
  meal: MealSchema,
});

const MealPreferenceLogSchema = zod.object({
  preference_log_id: zod.string().uuid(),
  user_id: zod.string().uuid(),
  meal_id: zod.string().uuid(),
  liked: zod.boolean(),
  timestamp: zod.coerce.date(),
});

export const MealPreferenceResponseSchema = zod.object({
  message: zod.string(),
  preference: MealPreferenceLogSchema,
});

const MealReplacementResponseSchema = zod.object({
  message: zod.string(),
  meal: MealSchema,
  replaced_meal_id: zod.string().uuid(),
});

export const SwapMealResponseSchema = MealReplacementResponseSchema;
export const RegenerateMealResponseSchema = MealReplacementResponseSchema;
