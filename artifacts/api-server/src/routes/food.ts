import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import {
  foodExclusionsTable,
  nutrientThresholdsTable,
  dailyLogsTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { verifyToken } from "../middlewares/auth";
import { checkFoodWithAI, checkRestaurantItemWithAI, getRestaurantAlternativeWithAI } from "../lib/ai";
import { getUserAIContext } from "../lib/userContext";
import { makerCheckerFoodCheck } from "../lib/makerChecker";
import { getRestaurantNutrition, debugRestaurantSheet } from "../lib/restaurantDb";
import type { NutritionSource } from "../lib/restaurantDb";
import { validateAndRespond, FoodCheckResponseSchema, RestaurantCheckResponseSchema } from "../lib/responseValidation";

import { FOOD_DATABASE, FoodEntry, SafetyRating, scaleNutrients, findFood } from "@workspace/food-db";

const router: IRouter = Router();

const FoodCheckRequestSchema = z.object({
  food_name: z.string().min(1),
  servings: z.number().positive().optional().default(1),
  meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]).optional(),
});

function computePersonalizedRating(
  entry: FoodEntry,
  todayTotals: { total_potassium_mg?: number | null; total_sodium_mg?: number | null; total_protein_g?: number | null; total_phosphorus_mg?: number | null },
  thresholds: { potassium_mg_max?: number | null; sodium_mg_max?: number | null; protein_g_max?: number | null; phosphorus_mg_max?: number | null }
): { rating: SafetyRating; warnings: string[] } {
  const warnings: string[] = [];
  let rating: SafetyRating = entry.base_rating;

  const check = (nutrient: string, itemAmount: number, todayAmount: number | null | undefined, max: number | null | undefined) => {
    if (!max) return;
    const projectedTotal = (todayAmount ?? 0) + itemAmount;
    const pct = projectedTotal / max;
    if (pct > 1.0) {
      warnings.push(`Adding this food will exceed your daily ${nutrient} limit (${Math.round(pct * 100)}% of limit)`);
      rating = "Red";
    } else if (pct > 0.8 && rating !== "Red") {
      warnings.push(`This will bring your daily ${nutrient} to ${Math.round(pct * 100)}% of your limit`);
      if (rating === "Green") rating = "Yellow";
    }
  };

  check("potassium", entry.potassium_mg, todayTotals.total_potassium_mg, thresholds.potassium_mg_max);
  check("sodium", entry.sodium_mg, todayTotals.total_sodium_mg, thresholds.sodium_mg_max);
  check("protein", entry.protein_g, todayTotals.total_protein_g, thresholds.protein_g_max);
  check("phosphorus", entry.phosphorus_mg, todayTotals.total_phosphorus_mg, thresholds.phosphorus_mg_max);

  return { rating, warnings };
}

router.get("/", (_req, res) => {
  res.json({
    name: "Kidney Sidekick API",
    version: "1.0.0",
    description: "Food safety checker for Chronic Kidney Disease (CKD) patients using a traffic light system.",
    endpoints: {
      "GET /api/": "API info",
      "POST /api/auth/register": "Register a new user",
      "POST /api/auth/login": "Login and get JWT token",
      "POST /api/food/check": "Check if a food is safe (auth optional — personalized when logged in)",
      "GET /api/meals": "Get meal suggestions (auth required)",
      "POST /api/meals": "Add a meal (auth required)",
      "POST /api/meals/preference": "Like or dislike a meal (auth required)",
      "GET /api/logs/daily": "Get daily diet logs (auth required)",
      "POST /api/logs/daily": "Log foods eaten today (auth required)",
      "POST /api/labs/upload": "Submit a lab result (auth required)",
      "GET /api/labs/trends": "View lab trends (auth required)",
      "GET /api/preferences": "Get user preferences and thresholds (auth required)",
      "POST /api/preferences": "Update user preferences (auth required)",
      "POST /api/preferences/thresholds": "Update nutrient thresholds (auth required)",
      "POST /api/preferences/exclusions": "Add a food exclusion (auth required)",
      "POST /api/preferences/comorbidities": "Add a comorbidity (auth required)",
    },
    traffic_light: {
      Green: "Safe to eat — low in potassium, sodium, phosphorus, and protein",
      Yellow: "Eat in moderation — some nutrients require attention",
      Red: "Avoid or strictly limit — high in one or more restricted nutrients",
    },
  });
});

router.post("/food/check", async (req, res) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  let userId: string | null = null;
  if (token) {
    const payload = verifyToken(token);
    if (payload) userId = payload.user_id;
  }

  const parse = FoodCheckRequestSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request body", details: parse.error.issues });
    return;
  }

  const { food_name, servings, meal_type } = parse.data;

  let excludedFoods: string[] = [];
  let thresholds: { potassium_mg_max?: number | null; sodium_mg_max?: number | null; protein_g_max?: number | null; phosphorus_mg_max?: number | null } = {};
  let todayTotals: { total_potassium_mg?: number | null; total_sodium_mg?: number | null; total_protein_g?: number | null; total_phosphorus_mg?: number | null } = {};

  if (userId) {
    const [exclusionRows, thresholdRow, todayLog] = await Promise.all([
      db.select({ food_item: foodExclusionsTable.food_item }).from(foodExclusionsTable).where(eq(foodExclusionsTable.user_id, userId)),
      db.select().from(nutrientThresholdsTable).where(eq(nutrientThresholdsTable.user_id, userId)).limit(1),
      db.select().from(dailyLogsTable).where(and(
        eq(dailyLogsTable.user_id, userId),
        eq(dailyLogsTable.log_date, new Date().toISOString().slice(0, 10))
      )).limit(1),
    ]);
    excludedFoods = exclusionRows.map((r) => r.food_item.toLowerCase());
    if (thresholdRow[0]) thresholds = thresholdRow[0];
    if (todayLog[0]) todayTotals = todayLog[0];
  }

  const isExcluded = excludedFoods.some(
    (ex) => food_name.toLowerCase().includes(ex) || ex.includes(food_name.toLowerCase())
  );

  if (isExcluded) {
    validateAndRespond(req, res, FoodCheckResponseSchema, {
      food_name,
      safety_rating: "Red",
      nutrient_breakdown: null,
      serving_label: null,
      servings,
      portion_guidance: "This food is on your personal exclusion list.",
      explanation: `"${food_name}" is excluded from your diet. Please check your food exclusions list.`,
      personalized: true,
      warnings: ["This food is on your personal exclusion list"],
    });
    return;
  }

  const rawEntry = findFood(food_name);

  if (!rawEntry) {
    const aiContext = userId
      ? await getUserAIContext(userId, true).catch(() => null)
      : null;

    if (!aiContext) {
      validateAndRespond(req, res, FoodCheckResponseSchema, {
        food_name,
        safety_rating: "Yellow",
        nutrient_breakdown: null,
        serving_label: null,
        servings,
        portion_guidance: "Consult your renal dietitian before consuming unfamiliar foods.",
        explanation: `"${food_name}" is not in our database. Stick to known kidney-friendly options when in doubt.`,
        personalized: false,
        warnings: [],
        ai_generated: false,
      });
      return;
    }

    try {
      const aiResult = await checkFoodWithAI(food_name, servings, aiContext);
      const scaledNutrients = {
        protein_g: Math.round(aiResult.protein_g_per_serving * servings * 10) / 10,
        potassium_mg: Math.round(aiResult.potassium_mg_per_serving * servings * 10) / 10,
        sodium_mg: Math.round(aiResult.sodium_mg_per_serving * servings * 10) / 10,
        phosphorus_mg: Math.round(aiResult.phosphorus_mg_per_serving * servings * 10) / 10,
      };

      const checked = await makerCheckerFoodCheck(
        userId!,
        aiResult.safety_rating,
        scaledNutrients,
        thresholds,
        todayTotals,
        false
      );

      validateAndRespond(req, res, FoodCheckResponseSchema, {
        food_name,
        safety_rating: checked.rating,
        servings,
        serving_label: aiResult.serving_label,
        meal_type: meal_type ?? null,
        nutrient_breakdown: {
          calories: Math.round(aiResult.calories_per_serving * servings * 10) / 10,
          protein_g: scaledNutrients.protein_g,
          potassium_mg: scaledNutrients.potassium_mg,
          sodium_mg: scaledNutrients.sodium_mg,
          phosphorus_mg: scaledNutrients.phosphorus_mg,
          fluid_ml: Math.round(aiResult.fluid_ml_per_serving * servings * 10) / 10,
        },
        portion_guidance: aiResult.portion_guidance,
        explanation: aiResult.explanation,
        personalized: true,
        warnings: checked.warnings,
        ai_generated: true,
      });
    } catch {
      validateAndRespond(req, res, FoodCheckResponseSchema, {
        food_name,
        safety_rating: "Yellow",
        nutrient_breakdown: null,
        serving_label: null,
        servings,
        portion_guidance: "Consult your renal dietitian before consuming unfamiliar foods.",
        explanation: `We couldn't retrieve data for "${food_name}" right now. When in doubt, consult your dietitian.`,
        personalized: !!userId,
        warnings: [],
        ai_generated: false,
      });
    }
    return;
  }

  const scaledEntry = scaleNutrients(rawEntry, servings);
  let finalRating: SafetyRating = rawEntry.base_rating;
  let warnings: string[] = [];

  if (userId) {
    const checkerResult = await makerCheckerFoodCheck(
      userId,
      rawEntry.base_rating,
      {
        protein_g: scaledEntry.protein_g,
        potassium_mg: scaledEntry.potassium_mg,
        sodium_mg: scaledEntry.sodium_mg,
        phosphorus_mg: scaledEntry.phosphorus_mg,
      },
      thresholds,
      todayTotals,
      false
    );
    finalRating = checkerResult.rating;
    warnings = checkerResult.warnings;
  }

  validateAndRespond(req, res, FoodCheckResponseSchema, {
    food_name,
    safety_rating: finalRating,
    servings,
    serving_label: rawEntry.serving_label,
    meal_type: meal_type ?? null,
    nutrient_breakdown: {
      calories: scaledEntry.calories,
      protein_g: scaledEntry.protein_g,
      potassium_mg: scaledEntry.potassium_mg,
      sodium_mg: scaledEntry.sodium_mg,
      phosphorus_mg: scaledEntry.phosphorus_mg,
      fluid_ml: scaledEntry.fluid_ml,
    },
    portion_guidance: rawEntry.portion_guidance,
    explanation: rawEntry.explanation,
    personalized: !!userId,
    warnings,
    ai_generated: false,
  });
});

const RestaurantCheckRequestSchema = z.object({
  restaurant_name: z.string().min(1),
  menu_item: z.string().min(1),
});

// ── Restaurant debug endpoint ──────────────────────────────────────────────────
router.get("/food/restaurant-debug", async (req, res) => {
  const restaurant = req.query["restaurant"] as string | undefined;
  const item = req.query["item"] as string | undefined;

  if (!restaurant || !item) {
    res.status(400).json({ error: "Missing required query params: restaurant, item" });
    return;
  }

  try {
    const debug = await debugRestaurantSheet(restaurant, item);
    res.json(debug);
  } catch (err) {
    req.log.error({ err }, "Restaurant debug endpoint error");
    res.status(500).json({ error: "Failed to fetch debug info from restaurant sheet" });
  }
});

router.post("/food/restaurant-check", async (req, res) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  let userId: string | null = null;
  if (token) {
    const payload = verifyToken(token);
    if (payload) userId = payload.user_id;
  }

  const parse = RestaurantCheckRequestSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request body", details: parse.error.issues });
    return;
  }

  const { restaurant_name, menu_item } = parse.data;

  let excludedFoods: string[] = [];
  let thresholds: { potassium_mg_max?: number | null; sodium_mg_max?: number | null; protein_g_max?: number | null; phosphorus_mg_max?: number | null } = {};
  let todayTotals: { total_potassium_mg?: number | null; total_sodium_mg?: number | null; total_protein_g?: number | null; total_phosphorus_mg?: number | null } = {};

  if (userId) {
    const [exclusionRows, thresholdRow, todayLog] = await Promise.all([
      db.select({ food_item: foodExclusionsTable.food_item }).from(foodExclusionsTable).where(eq(foodExclusionsTable.user_id, userId)),
      db.select().from(nutrientThresholdsTable).where(eq(nutrientThresholdsTable.user_id, userId)).limit(1),
      db.select().from(dailyLogsTable).where(and(
        eq(dailyLogsTable.user_id, userId),
        eq(dailyLogsTable.log_date, new Date().toISOString().slice(0, 10))
      )).limit(1),
    ]);
    excludedFoods = exclusionRows.map((r) => r.food_item.toLowerCase());
    if (thresholdRow[0]) thresholds = thresholdRow[0];
    if (todayLog[0]) todayTotals = todayLog[0];
  }

  const isExcluded = excludedFoods.some(
    (ex) => menu_item.toLowerCase().includes(ex) || ex.includes(menu_item.toLowerCase())
  );

  if (isExcluded) {
    validateAndRespond(req, res, RestaurantCheckResponseSchema, {
      food_name: menu_item,
      restaurant_name,
      safety_rating: "Red",
      nutrient_breakdown: null,
      portion_guidance: "This food is on your personal exclusion list.",
      explanation: `"${menu_item}" contains an ingredient on your exclusion list. Please review your dietary restrictions.`,
      personalized: true,
      warnings: ["This food is on your personal exclusion list"],
      ai_generated: false,
      best_alternative: null,
    });
    return;
  }

  const aiContext = userId
    ? await getUserAIContext(userId, true).catch(() => null)
    : {
        ckd_stage: 3,
        weight_kg: 70,
        dialysis_type: null,
        comorbidities: [],
        thresholds: {},
        today_totals: {},
      };

  if (!aiContext) {
    res.status(500).json({ error: "Could not load user profile" });
    return;
  }

  // ── Step 1: Try official restaurant nutrition DB first ──────────────────────
  const dbLookup = await getRestaurantNutrition(restaurant_name, menu_item);

  if (dbLookup.found) {
    // We have official data — merge with AI only for missing fields
    const db = dbLookup;

    // All required nutrients — any missing one triggers AI backfill
    const REQUIRED_NUTRIENTS_KEYS = ["calories", "protein_g", "potassium_mg", "sodium_mg", "phosphorus_mg"] as const;
    const allRequiredPresent = REQUIRED_NUTRIENTS_KEYS.every((k) => db[k] != null);

    // Nutrients assembled from DB (null means not in DB — never use 0 as a sentinel)
    let mergedNutrients: {
      calories: number | null;
      protein_g: number | null;
      potassium_mg: number | null;
      sodium_mg: number | null;
      phosphorus_mg: number | null;
      fluid_ml: number | null;
    } = {
      calories:      db.calories      ?? null,
      protein_g:     db.protein_g     ?? null,
      potassium_mg:  db.potassium_mg  ?? null,
      sodium_mg:     db.sodium_mg     ?? null,
      phosphorus_mg: db.phosphorus_mg ?? null,
      fluid_ml:      db.fluid_ml      ?? null,
    };

    let nutritionSource: NutritionSource = db.nutrition_source;
    let portionGuidance = db.serving_size
      ? `Official serving size: ${db.serving_size}. Consult your renal dietitian for personalized portion advice.`
      : "Consult your renal dietitian for personalized portion advice.";
    let explanation = `Official nutrition data for ${db.menu_item} at ${db.restaurant}.`;
    let aiGeneratedFlag = false;

    if (!allRequiredPresent) {
      // Partial match — attempt AI fill for any missing required nutrient.
      // If AI fill fails, fall through to the full AI workflow to avoid computing a
      // safety rating from incomplete data.
      //
      // INVARIANT: AI values only fill null slots — any field the sheet already
      // provided is never overwritten. The `== null` guard on every assignment
      // below is the enforcement point for this invariant.
      let aiResult;
      try {
        aiResult = await checkRestaurantItemWithAI(restaurant_name, menu_item, aiContext);
      } catch {
        aiResult = null;
      }

      if (!aiResult) {
        // AI fill failed — required nutrients remain null.
        // The guard below will catch this and fall through to the full AI workflow.
      } else {
        // Sheet values take absolute precedence — AI may only fill fields that
        // are still null after the sheet lookup. Do NOT replace this pattern
        // with unconditional assignment; doing so would silently overwrite
        // official nutrition data with AI estimates.
        if (mergedNutrients.calories      == null) mergedNutrients.calories      = aiResult.calories;
        if (mergedNutrients.protein_g     == null) mergedNutrients.protein_g     = aiResult.protein_g;
        if (mergedNutrients.potassium_mg  == null) mergedNutrients.potassium_mg  = aiResult.potassium_mg;
        if (mergedNutrients.sodium_mg     == null) mergedNutrients.sodium_mg     = aiResult.sodium_mg;
        if (mergedNutrients.phosphorus_mg == null) mergedNutrients.phosphorus_mg = aiResult.phosphorus_mg;
        if (mergedNutrients.fluid_ml      == null) mergedNutrients.fluid_ml      = aiResult.fluid_ml;
        portionGuidance = aiResult.portion_guidance;
        explanation = aiResult.explanation;
        aiGeneratedFlag = true;
        nutritionSource = "Official + AI Estimated Nutrients";
      }
    }

    // Only proceed with DB path if ALL required nutrients are now present (either from
    // DB or successfully AI-filled). Any remaining null means the AI fill failed and we
    // must fall through to the full AI workflow unconditionally.
    if (
      mergedNutrients.calories      != null &&
      mergedNutrients.protein_g     != null &&
      mergedNutrients.potassium_mg  != null &&
      mergedNutrients.sodium_mg     != null &&
      mergedNutrients.phosphorus_mg != null
    ) {
      const { computeBaseRating: rateNutrients } = await import("../lib/usda");
      const baseRating = rateNutrients({
        sodium_mg:     mergedNutrients.sodium_mg,
        potassium_mg:  mergedNutrients.potassium_mg,
        phosphorus_mg: mergedNutrients.phosphorus_mg,
      });

      let finalRating = baseRating;
      let warnings: string[] = [];

      if (userId) {
        const checked = await makerCheckerFoodCheck(
          userId,
          baseRating,
          {
            protein_g:     mergedNutrients.protein_g     ?? undefined,
            potassium_mg:  mergedNutrients.potassium_mg,
            sodium_mg:     mergedNutrients.sodium_mg,
            phosphorus_mg: mergedNutrients.phosphorus_mg,
          },
          thresholds,
          todayTotals,
          false
        );
        finalRating = checked.rating;
        warnings = checked.warnings;
      } else {
        // Non-authenticated: flag items that use a large share of typical daily limits
        const checkAnon = (label: string, amount: number, max: number) => {
          if (amount / max > 0.5) {
            warnings.push(`This item contains a significant portion of a typical daily ${label} limit`);
          }
        };
        checkAnon("sodium",    mergedNutrients.sodium_mg,    2300);
        checkAnon("potassium", mergedNutrients.potassium_mg, 2500);
        checkAnon("phosphorus",mergedNutrients.phosphorus_mg, 900);
      }

      let best_alternative = null;
      if (finalRating === "Yellow" || finalRating === "Red") {
        try {
          best_alternative = await getRestaurantAlternativeWithAI(
            restaurant_name,
            menu_item,
            finalRating,
            aiContext,
            {
              calories:      mergedNutrients.calories      ?? 0,
              protein_g:     mergedNutrients.protein_g     ?? 0,
              potassium_mg:  mergedNutrients.potassium_mg,
              sodium_mg:     mergedNutrients.sodium_mg,
              phosphorus_mg: mergedNutrients.phosphorus_mg,
            }
          );
        } catch {
          best_alternative = null;
        }
      }

      validateAndRespond(req, res, RestaurantCheckResponseSchema, {
        food_name: menu_item,
        restaurant_name,
        safety_rating: finalRating,
        nutrient_breakdown: {
          calories:      mergedNutrients.calories      ?? undefined,
          protein_g:     mergedNutrients.protein_g     ?? undefined,
          potassium_mg:  mergedNutrients.potassium_mg,
          sodium_mg:     mergedNutrients.sodium_mg,
          phosphorus_mg: mergedNutrients.phosphorus_mg,
          fluid_ml:      mergedNutrients.fluid_ml      ?? undefined,
        },
        portion_guidance: portionGuidance,
        explanation,
        personalized: !!userId,
        warnings,
        ai_generated: aiGeneratedFlag,
        best_alternative,
        nutrition_source: nutritionSource,
        data_source: db.data_source,
      });
      return;
    }
    // If we land here, required rating nutrients are still null (AI fill failed on a partial
    // DB row) — fall through to the full AI workflow below.
  }

  // ── Step 2: No DB match — run full AI workflow ──────────────────────────────
  try {
    const aiResult = await checkRestaurantItemWithAI(restaurant_name, menu_item, aiContext);

    const nutrients = {
      protein_g: aiResult.protein_g,
      potassium_mg: aiResult.potassium_mg,
      sodium_mg: aiResult.sodium_mg,
      phosphorus_mg: aiResult.phosphorus_mg,
    };

    let finalRating = aiResult.safety_rating;
    let warnings: string[] = [];

    if (userId) {
      const checked = await makerCheckerFoodCheck(
        userId,
        aiResult.safety_rating,
        nutrients,
        thresholds,
        todayTotals,
        false
      );
      finalRating = checked.rating;
      warnings = checked.warnings;
    } else {
      const check = (nutrientLabel: string, itemAmount: number, max: number | null | undefined) => {
        if (!max) return;
        const pct = itemAmount / max;
        if (pct > 0.5) {
          warnings.push(`This item contains a significant portion of a typical daily ${nutrientLabel} limit`);
        }
      };
      check("sodium", aiResult.sodium_mg, 2300);
      check("potassium", aiResult.potassium_mg, 2500);
      check("phosphorus", aiResult.phosphorus_mg, 900);
    }

    let best_alternative = null;
    if (finalRating === "Yellow" || finalRating === "Red") {
      try {
        best_alternative = await getRestaurantAlternativeWithAI(
          restaurant_name,
          menu_item,
          finalRating,
          aiContext,
          {
            calories: aiResult.calories,
            protein_g: aiResult.protein_g,
            potassium_mg: aiResult.potassium_mg,
            sodium_mg: aiResult.sodium_mg,
            phosphorus_mg: aiResult.phosphorus_mg,
          }
        );
      } catch {
        best_alternative = null;
      }
    }

    validateAndRespond(req, res, RestaurantCheckResponseSchema, {
      food_name: menu_item,
      restaurant_name,
      safety_rating: finalRating,
      nutrient_breakdown: {
        calories: aiResult.calories,
        protein_g: aiResult.protein_g,
        potassium_mg: aiResult.potassium_mg,
        sodium_mg: aiResult.sodium_mg,
        phosphorus_mg: aiResult.phosphorus_mg,
        fluid_ml: aiResult.fluid_ml,
      },
      portion_guidance: aiResult.portion_guidance,
      explanation: aiResult.explanation,
      personalized: !!userId,
      warnings,
      ai_generated: true,
      best_alternative,
      nutrition_source: "AI Estimated",
      data_source: "ai",
    });
  } catch {
    res.status(500).json({
      error: "Could not check this restaurant item. Please try again.",
    });
  }
});

export default router;
