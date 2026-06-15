import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import {
  preferencesTable,
  nutrientThresholdsTable,
  foodExclusionsTable,
  comorbiditiesTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import {
  validateAndRespond,
  GetPreferencesResponseSchema,
  UpdatePreferencesResponseSchema,
  UpdateThresholdsResponseSchema,
  PostExclusionResponseSchema,
  PostComorbidityResponseSchema,
} from "../lib/responseValidation";

const router: IRouter = Router();

const UpdatePreferencesSchema = z.object({
  diet_type: z.enum(["high", "normal", "low"]).optional(),
  fluid_limit_ml: z.number().int().positive().optional(),
  top_cuisines: z
    .array(z.object({ cuisine_name: z.string(), priority_rank: z.number().int().min(1).max(3) }))
    .max(3)
    .optional(),
});

const UpdateThresholdsSchema = z.object({
  protein_g_max: z.number().positive().optional(),
  potassium_mg_max: z.number().positive().optional(),
  sodium_mg_max: z.number().positive().optional(),
  phosphorus_mg_max: z.number().positive().optional(),
  fluid_ml_max: z.number().positive().optional(),
  calories_max: z.number().positive().optional(),
});

const AddExclusionSchema = z.object({
  food_item: z.string().min(1).max(100),
  reason: z.string().max(255).optional(),
});

const AddComorbiditySchema = z.object({
  comorbidity_name: z.string().min(1).max(50),
  severity: z.enum(["mild", "moderate", "severe"]).optional(),
});

router.get("/preferences", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const [prefs] = await db
    .select()
    .from(preferencesTable)
    .where(eq(preferencesTable.user_id, user_id))
    .limit(1);

  const [thresholds] = await db
    .select()
    .from(nutrientThresholdsTable)
    .where(eq(nutrientThresholdsTable.user_id, user_id))
    .limit(1);

  const exclusions = await db
    .select()
    .from(foodExclusionsTable)
    .where(eq(foodExclusionsTable.user_id, user_id));

  const comorbidities = await db
    .select()
    .from(comorbiditiesTable)
    .where(eq(comorbiditiesTable.user_id, user_id));

  validateAndRespond(req, res, GetPreferencesResponseSchema, {
    preferences: prefs ?? null,
    thresholds: thresholds ?? null,
    exclusions,
    comorbidities,
  });
});

router.post("/preferences", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const parse = UpdatePreferencesSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const [existing] = await db
    .select()
    .from(preferencesTable)
    .where(eq(preferencesTable.user_id, user_id))
    .limit(1);

  let prefs;
  if (existing) {
    [prefs] = await db
      .update(preferencesTable)
      .set({ ...parse.data, updated_at: new Date() })
      .where(eq(preferencesTable.preference_id, existing.preference_id))
      .returning();
  } else {
    [prefs] = await db
      .insert(preferencesTable)
      .values({ user_id, diet_type: "normal", ...parse.data })
      .returning();
  }

  validateAndRespond(req, res, UpdatePreferencesResponseSchema, {
    message: "Preferences updated",
    preferences: prefs,
  });
});

router.post("/preferences/thresholds", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const parse = UpdateThresholdsSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const [existing] = await db
    .select()
    .from(nutrientThresholdsTable)
    .where(eq(nutrientThresholdsTable.user_id, user_id))
    .limit(1);

  let thresholds;
  if (existing) {
    [thresholds] = await db
      .update(nutrientThresholdsTable)
      .set({ ...parse.data, updated_at: new Date() })
      .where(eq(nutrientThresholdsTable.threshold_id, existing.threshold_id))
      .returning();
  } else {
    [thresholds] = await db
      .insert(nutrientThresholdsTable)
      .values({ user_id, ...parse.data })
      .returning();
  }

  validateAndRespond(req, res, UpdateThresholdsResponseSchema, {
    message: "Nutrient thresholds updated",
    thresholds,
  });
});

router.post("/preferences/exclusions", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const parse = AddExclusionSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const [exclusion] = await db
    .insert(foodExclusionsTable)
    .values({ user_id, ...parse.data })
    .returning();

  validateAndRespond(req, res, PostExclusionResponseSchema, {
    message: "Food exclusion added",
    exclusion,
  }, 201);
});

router.delete("/preferences/exclusions/:exclusion_id", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const exclusion_id = req.params.exclusion_id as string;

  const [existing] = await db
    .select()
    .from(foodExclusionsTable)
    .where(eq(foodExclusionsTable.exclusion_id, exclusion_id))
    .limit(1);

  if (!existing || existing.user_id !== user_id) {
    res.status(404).json({ error: "Exclusion not found" });
    return;
  }

  await db.delete(foodExclusionsTable).where(eq(foodExclusionsTable.exclusion_id, exclusion_id));
  res.json({ message: "Food exclusion removed" });
});

router.post("/preferences/comorbidities", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const parse = AddComorbiditySchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const [comorbidity] = await db
    .insert(comorbiditiesTable)
    .values({ user_id, ...parse.data })
    .returning();

  validateAndRespond(req, res, PostComorbidityResponseSchema, {
    message: "Comorbidity added",
    comorbidity,
  }, 201);
});

export default router;
