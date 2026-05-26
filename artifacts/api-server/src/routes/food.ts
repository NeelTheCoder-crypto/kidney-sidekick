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

const router: IRouter = Router();

const FoodCheckRequestSchema = z.object({
  food_name: z.string().min(1),
  servings: z.number().positive().optional().default(1),
  meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]).optional(),
});

type SafetyRating = "Green" | "Yellow" | "Red";

interface FoodEntry {
  calories: number;
  protein_g: number;
  potassium_mg: number;
  sodium_mg: number;
  phosphorus_mg: number;
  fluid_ml: number;
  serving_size_g: number;
  serving_label: string;
  base_rating: SafetyRating;
  explanation: string;
  portion_guidance: string;
}

const FOOD_DATABASE: Record<string, FoodEntry> = {
  apple: {
    calories: 52,
    protein_g: 0.3,
    potassium_mg: 107,
    sodium_mg: 1,
    phosphorus_mg: 11,
    fluid_ml: 86,
    serving_size_g: 182,
    serving_label: "1 medium apple (182g)",
    base_rating: "Green",
    explanation: "Apples are low in potassium, sodium, and phosphorus — a great choice for CKD patients.",
    portion_guidance: "1 medium apple (182g) is safe. Remove the skin to reduce potassium slightly.",
  },
  blueberry: {
    calories: 57,
    protein_g: 0.7,
    potassium_mg: 77,
    sodium_mg: 1,
    phosphorus_mg: 12,
    fluid_ml: 84,
    serving_size_g: 74,
    serving_label: "½ cup (74g)",
    base_rating: "Green",
    explanation: "Blueberries are kidney-friendly superfoods — very low in all restricted nutrients.",
    portion_guidance: "½ cup (74g) is a safe, satisfying serving.",
  },
  strawberry: {
    calories: 32,
    protein_g: 0.7,
    potassium_mg: 153,
    sodium_mg: 1,
    phosphorus_mg: 24,
    fluid_ml: 91,
    serving_size_g: 76,
    serving_label: "½ cup (76g)",
    base_rating: "Green",
    explanation: "Strawberries are low in potassium and sodium, making them safe for CKD patients.",
    portion_guidance: "½ cup (76g) is a kidney-friendly portion.",
  },
  cabbage: {
    calories: 25,
    protein_g: 1.3,
    potassium_mg: 170,
    sodium_mg: 13,
    phosphorus_mg: 26,
    fluid_ml: 92,
    serving_size_g: 89,
    serving_label: "1 cup raw (89g)",
    base_rating: "Green",
    explanation: "Cabbage is a low-potassium vegetable and a great kidney-friendly option.",
    portion_guidance: "1 cup raw (89g) or ½ cup cooked is safe.",
  },
  cauliflower: {
    calories: 25,
    protein_g: 2.0,
    potassium_mg: 299,
    sodium_mg: 30,
    phosphorus_mg: 44,
    fluid_ml: 92,
    serving_size_g: 62,
    serving_label: "½ cup cooked (62g)",
    base_rating: "Green",
    explanation: "Cauliflower has moderate potassium but overall is safe for most CKD diets.",
    portion_guidance: "½ cup cooked (62g) is a good serving size.",
  },
  white_rice: {
    calories: 130,
    protein_g: 2.7,
    potassium_mg: 26,
    sodium_mg: 0,
    phosphorus_mg: 43,
    fluid_ml: 68,
    serving_size_g: 79,
    serving_label: "½ cup cooked (79g)",
    base_rating: "Green",
    explanation: "White rice is very low in potassium and sodium — ideal for CKD patients.",
    portion_guidance: "½ cup cooked (79g) is recommended. Avoid seasoned or instant rice.",
  },
  egg_white: {
    calories: 17,
    protein_g: 3.6,
    potassium_mg: 54,
    sodium_mg: 55,
    phosphorus_mg: 5,
    fluid_ml: 88,
    serving_size_g: 66,
    serving_label: "2 egg whites (66g)",
    base_rating: "Green",
    explanation: "Egg whites provide high-quality protein with low phosphorus — a preferred protein source in CKD.",
    portion_guidance: "2 egg whites per serving is recommended. Avoid the yolk as it's higher in phosphorus.",
  },
  chicken: {
    calories: 165,
    protein_g: 31,
    potassium_mg: 220,
    sodium_mg: 70,
    phosphorus_mg: 220,
    fluid_ml: 65,
    serving_size_g: 85,
    serving_label: "3 oz cooked (85g)",
    base_rating: "Yellow",
    explanation: "Chicken is a good protein source but has moderate potassium and phosphorus. Limit portion size and avoid processed or seasoned varieties.",
    portion_guidance: "3 oz cooked (85g) per meal. Avoid marinated, canned, or salted chicken.",
  },
  salmon: {
    calories: 208,
    protein_g: 25,
    potassium_mg: 628,
    sodium_mg: 59,
    phosphorus_mg: 371,
    fluid_ml: 62,
    serving_size_g: 85,
    serving_label: "3 oz (85g)",
    base_rating: "Yellow",
    explanation: "Salmon is nutritious but higher in potassium and phosphorus. Eat in moderation.",
    portion_guidance: "3 oz (85g) once or twice per week. Fresh or frozen without added salt.",
  },
  bread: {
    calories: 79,
    protein_g: 3,
    potassium_mg: 115,
    sodium_mg: 400,
    phosphorus_mg: 57,
    fluid_ml: 37,
    serving_size_g: 30,
    serving_label: "1 slice (30g)",
    base_rating: "Yellow",
    explanation: "Regular bread can be high in sodium and phosphorus additives. Choose low-sodium white bread.",
    portion_guidance: "1 slice white bread. Avoid whole wheat, multigrain, and high-phosphate breads.",
  },
  orange: {
    calories: 47,
    protein_g: 1.0,
    potassium_mg: 237,
    sodium_mg: 0,
    phosphorus_mg: 17,
    fluid_ml: 88,
    serving_size_g: 65,
    serving_label: "½ small orange (65g)",
    base_rating: "Yellow",
    explanation: "Oranges are moderately high in potassium. Enjoy only in small amounts.",
    portion_guidance: "½ small orange (65g). Avoid orange juice — it's much higher in potassium per serving.",
  },
  banana: {
    calories: 89,
    protein_g: 1.1,
    potassium_mg: 422,
    sodium_mg: 1,
    phosphorus_mg: 22,
    fluid_ml: 75,
    serving_size_g: 118,
    serving_label: "1 medium banana (118g)",
    base_rating: "Red",
    explanation: "Bananas are very high in potassium and should be avoided or strictly limited in CKD.",
    portion_guidance: "Avoid. If craving fruit, try ½ cup blueberries or 1 small apple instead.",
  },
  potato: {
    calories: 87,
    protein_g: 1.9,
    potassium_mg: 897,
    sodium_mg: 10,
    phosphorus_mg: 57,
    fluid_ml: 79,
    serving_size_g: 150,
    serving_label: "1 medium potato (150g)",
    base_rating: "Red",
    explanation: "Potatoes are extremely high in potassium. Leaching can reduce potassium by ~50%.",
    portion_guidance: "Avoid. If needed, leach: peel, dice, soak in water 4hrs, drain, then boil in fresh water.",
  },
  tomato: {
    calories: 18,
    protein_g: 0.9,
    potassium_mg: 237,
    sodium_mg: 5,
    phosphorus_mg: 24,
    fluid_ml: 94,
    serving_size_g: 123,
    serving_label: "1 medium tomato (123g)",
    base_rating: "Red",
    explanation: "Tomatoes are high in potassium. Avoid tomato sauces, paste, and juices especially.",
    portion_guidance: "Limit to 2 cherry tomatoes (30g) max. Avoid tomato products entirely.",
  },
  spinach: {
    calories: 23,
    protein_g: 2.9,
    potassium_mg: 558,
    sodium_mg: 79,
    phosphorus_mg: 49,
    fluid_ml: 92,
    serving_size_g: 30,
    serving_label: "1 cup raw (30g)",
    base_rating: "Red",
    explanation: "Spinach is very high in potassium and phosphorus — limit or avoid in CKD diets.",
    portion_guidance: "Avoid. Use cabbage, cauliflower, or lettuce as kidney-friendly alternatives.",
  },
  avocado: {
    calories: 160,
    protein_g: 2.0,
    potassium_mg: 708,
    sodium_mg: 7,
    phosphorus_mg: 52,
    fluid_ml: 73,
    serving_size_g: 50,
    serving_label: "¼ avocado (50g)",
    base_rating: "Red",
    explanation: "Avocados are extremely high in potassium — avoid or limit to very small portions.",
    portion_guidance: "Avoid. If needed, limit to ¼ avocado (50g) and count toward daily potassium.",
  },
  processed_cheese: {
    calories: 371,
    protein_g: 22,
    potassium_mg: 119,
    sodium_mg: 1242,
    phosphorus_mg: 1089,
    fluid_ml: 39,
    serving_size_g: 21,
    serving_label: "1 slice (21g)",
    base_rating: "Red",
    explanation: "Processed cheese is very high in sodium and phosphorus — not recommended for CKD patients.",
    portion_guidance: "Avoid processed cheese. If needed, use a small amount of fresh mozzarella (low in phosphorus).",
  },
  whole_milk: {
    calories: 61,
    protein_g: 3.2,
    potassium_mg: 150,
    sodium_mg: 43,
    phosphorus_mg: 84,
    fluid_ml: 88,
    serving_size_g: 120,
    serving_label: "½ cup (120ml)",
    base_rating: "Red",
    explanation: "Whole milk is high in phosphorus and counts toward fluid limits. Use only in small amounts.",
    portion_guidance: "Limit to ½ cup (120ml) per day. Count toward fluid intake if on fluid restriction.",
  },
};

function scaleNutrients(entry: FoodEntry, servings: number): FoodEntry {
  const scale = (servings * entry.serving_size_g) / 100;
  return {
    ...entry,
    calories: Math.round(entry.calories * scale * 10) / 10,
    protein_g: Math.round(entry.protein_g * scale * 10) / 10,
    potassium_mg: Math.round(entry.potassium_mg * scale * 10) / 10,
    sodium_mg: Math.round(entry.sodium_mg * scale * 10) / 10,
    phosphorus_mg: Math.round(entry.phosphorus_mg * scale * 10) / 10,
    fluid_ml: Math.round(entry.fluid_ml * scale * 10) / 10,
  };
}

function findFood(foodName: string): FoodEntry | null {
  const normalized = foodName.toLowerCase().trim().replace(/\s+/g, "_");
  if (FOOD_DATABASE[normalized]) return FOOD_DATABASE[normalized];

  const partialKey = Object.keys(FOOD_DATABASE).find(
    (key) => normalized.includes(key) || key.includes(normalized)
  );
  return partialKey ? FOOD_DATABASE[partialKey] : null;
}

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
    res.json({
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
      res.json({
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

      res.json({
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
      res.json({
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

  res.json({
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
    res.json({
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
          aiContext
        );
      } catch {
        best_alternative = null;
      }
    }

    res.json({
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
    });
  } catch {
    res.status(500).json({
      error: "Could not check this restaurant item. Please try again.",
    });
  }
});

export default router;
