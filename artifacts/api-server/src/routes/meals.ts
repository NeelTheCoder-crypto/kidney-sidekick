import { Router, type IRouter } from "express";
import { z, ZodError } from "zod";
import { affordableIngredientNames, estimateWeeklyGroceries, weeklyStaplesAreReused, underusedWeeklyStaples, reserveWeeklyGroceries, fitsReservedGroceries, reservedGroceryViolations, remainingGroceries, weeklyIngredientLimits, type GroceryReservation } from "../lib/groceryBudget";
import { WEEKLY_REPEAT_SOURCES, recipeOccurrences, reserveScheduledMeals } from "../lib/weeklyMealSchedule";
import { db } from "@workspace/db";
import { mealsTable, mealPreferenceLogsTable } from "@workspace/db";
import { eq, desc, and, between, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { generateMealsWithAI, type MealAIResult, type MealPantryOptions } from "../lib/ai";
import { getUserAIContext } from "../lib/userContext";
import { makerCheckerMeal } from "../lib/makerChecker";
import { logger } from "../lib/logger";
import {
  validateAndRespond,
  GetMealsResponseSchema,
  CreateMealResponseSchema,
  MealPreferenceResponseSchema,
  SwapMealResponseSchema,
  RegenerateMealResponseSchema,
  GenerateMealWeekResponseSchema,
  GetMealWeekResponseSchema,
} from "../lib/responseValidation";

const router: IRouter = Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;
const DEFAULT_WEEKLY_CUISINES = [
  "American",
  "Mediterranean",
  "Mexican",
  "Italian",
  "Indian",
  "East Asian",
  "Middle Eastern",
] as const;
const SHARED_WEEKLY_STAPLES = [
  "white rice",
  "rolled oats",
  "eggs",
  "chicken thighs",
  "cabbage",
  "carrots",
  "yellow onion",
  "garlic",
  "apples",
  "frozen green beans",
  "frozen cauliflower",
  "canola oil",
] as const;
const CUISINE_PANTRY: Record<string, string[]> = {
  american: ["black pepper", "dried oregano", "cornmeal"],
  mediterranean: ["lemon", "dried oregano", "paprika"],
  mexican: ["corn tortillas", "cumin", "lime", "paprika"],
  italian: ["pasta", "dried oregano", "paprika"],
  indian: ["cumin", "ground coriander", "turmeric", "ginger"],
  "east asian": ["ginger", "rice vinegar", "sesame oil"],
  "middle eastern": ["lemon", "cumin", "ground coriander", "paprika"],
};
const COSTLY_SPECIALTY_INGREDIENTS = [
  "truffle",
  "caviar",
  "lobster",
  "scallop",
  "pine nut",
  "macadamia",
  "saffron",
  "wagyu",
  "foie gras",
  "edible gold",
];
const CUISINE_INGREDIENT_EXCEPTIONS: Record<string, string[]> = {
  italian: ["pine nut"],
  persian: ["saffron"],
  spanish: ["saffron"],
};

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

const RegenerateMealSchema = z.object({
  feedback: z.string().trim().min(3).max(300),
});

const GenerateWeekSchema = z.object({
  week_start: z.string().regex(DATE_RE),
  replace_existing: z.boolean().optional(),
});

const EXCLUSION_ALIASES: Record<string, string[]> = {
  dairy: ["milk", "cheese", "yogurt", "butter", "cream", "whey", "casein"],
  egg: ["egg", "mayonnaise", "mayo", "aioli"],
  eggs: ["egg", "mayonnaise", "mayo", "aioli"],
  chicken: ["chicken", "poultry", "chicken broth", "chicken stock"],
  poultry: ["chicken", "turkey", "duck", "poultry", "chicken broth", "chicken stock"],
  vegan: ["chicken", "egg", "milk", "butter", "cheese", "yogurt", "fish", "meat"],
  vegetarian: ["chicken", "fish", "meat", "turkey", "duck"],
  gluten: ["wheat", "barley", "rye", "malt", "bread", "pasta"],
  wheat: ["wheat", "barley", "rye", "malt", "bread", "pasta"],
  corn: ["corn", "maize", "cornmeal", "tortilla"],
  grain: ["rice", "oats", "wheat", "barley", "rye", "corn", "pasta"],
  grains: ["rice", "oats", "wheat", "barley", "rye", "corn", "pasta"],
  soy: ["soy", "soya", "tofu", "edamame", "miso", "soy sauce"],
  fish: ["fish", "salmon", "tuna", "anchovy", "fish sauce"],
  shellfish: ["shellfish", "shrimp", "prawn", "crab", "lobster", "scallop"],
  nuts: ["almond", "walnut", "pecan", "cashew", "pistachio", "hazelnut", "peanut"],
};

export function normalizedMealName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function mealMatchesRequestedCuisine(
  meal: { cuisine_type: string },
  requestedCuisine?: string
): boolean {
  if (!requestedCuisine) return true;
  return meal.cuisine_type.trim().toLowerCase() === requestedCuisine.trim().toLowerCase();
}

export function mealUsesExcludedFood(meal: Awaited<ReturnType<typeof generateMealsWithAI>>[number], exclusions: string[]): boolean {
  const ingredientText = meal.ingredients.map((ingredient) => normalizedMealName(ingredient.name)).join(" ");
  return exclusions.some((raw) => {
    const exclusion = normalizedMealName(raw);
    const terms = [exclusion, ...(EXCLUSION_ALIASES[exclusion] ?? [])].map(normalizedMealName);
    return terms.some((term) => term.length > 1 && ingredientText.includes(term));
  });
}

function restrictionMatchesIngredient(ingredientName: string, rawRestriction: string): boolean {
  const restriction = normalizedMealName(rawRestriction);
  const terms = [restriction, ...(EXCLUSION_ALIASES[restriction] ?? [])].map(normalizedMealName);
  const ingredient = normalizedMealName(ingredientName);
  return terms.some((term) => term.length > 1 && ingredient.includes(term));
}

export function buildWeeklyPantry(
  context: NonNullable<Awaited<ReturnType<typeof getUserAIContext>>>,
  cuisines: string[]
): MealPantryOptions {
  const restrictions = context.dietary_restrictions ?? [];
  const cuisineIngredients = cuisines.flatMap((cuisine) => CUISINE_PANTRY[cuisine.trim().toLowerCase()] ?? []);
  const availableIngredients = [...new Set([...SHARED_WEEKLY_STAPLES, ...cuisineIngredients])]
    .filter((ingredient) => !restrictions.some((restriction) => restrictionMatchesIngredient(ingredient, restriction)));
  const availableStaples = SHARED_WEEKLY_STAPLES.filter((ingredient) => availableIngredients.includes(ingredient));
  const pricedIngredients = affordableIngredientNames.filter((ingredient) =>
    !restrictions.some((restriction) => restrictionMatchesIngredient(ingredient, restriction)));
  return { weeklyPantry: pricedIngredients, requiredPantryStaples: availableStaples };
}

export function mealUsesWeeklyPantryStaple(meal: MealAIResult, staples: string[]): boolean {
  const ingredients = meal.ingredients.map((ingredient) => normalizedMealName(ingredient.name));
  return staples.some((staple) => {
    const normalizedStaple = normalizedMealName(staple);
    return ingredients.some((ingredient) => ingredient.includes(normalizedStaple) || normalizedStaple.includes(ingredient));
  });
}

export function mealUsesCostlySpecialtyIngredient(
  meal: MealAIResult,
  requestedCuisine?: string,
  explicitRequest?: string
): boolean {
  const cuisine = requestedCuisine?.trim().toLowerCase() ?? "";
  const userRequest = normalizedMealName(explicitRequest ?? "");
  return meal.ingredients.some(({ name }) => {
    const ingredient = normalizedMealName(name);
    return COSTLY_SPECIALTY_INGREDIENTS.some((specialty) => {
      const normalizedSpecialty = normalizedMealName(specialty);
      if (!ingredient.includes(normalizedSpecialty)) return false;
      const requestIndex = userRequest.indexOf(normalizedSpecialty);
      const precedingRequestText = requestIndex >= 0 ? userRequest.slice(Math.max(0, requestIndex - 48), requestIndex) : "";
      const explicitlyRequested = requestIndex >= 0 &&
        !/(?:no|without|avoid|skip|not|dont|don t|do not)(?:\s+\w+){0,3}\s*$/.test(precedingRequestText);
      const culturallyRelevant = (CUISINE_INGREDIENT_EXCEPTIONS[cuisine] ?? [])
        .some((exception) => normalizedSpecialty === exception);
      return !explicitlyRequested && !culturallyRelevant;
    });
  });
}

function mergeReusablePantry(
  palette: MealPantryOptions,
  existingMeals: Array<{ ingredients: unknown }>
): MealPantryOptions {
  const ingredientCounts = new Map<string, number>();
  for (const meal of existingMeals) {
    if (!Array.isArray(meal.ingredients)) continue;
    const uniqueMealIngredients = new Set(
      meal.ingredients.flatMap((ingredient) =>
        ingredient && typeof ingredient === "object" && "name" in ingredient && typeof ingredient.name === "string"
          ? [ingredient.name.trim()]
          : []
      ).map((name) => normalizedMealName(name))
    );
    for (const name of uniqueMealIngredients) ingredientCounts.set(name, (ingredientCounts.get(name) ?? 0) + 1);
  }
  const recurringIngredients = [...ingredientCounts.entries()]
    .filter(([name]) => !COSTLY_SPECIALTY_INGREDIENTS.some((specialty) => name.includes(normalizedMealName(specialty))))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name]) => name);
  return {
    ...palette,
    weeklyPantry: [...new Set([...(palette.weeklyPantry ?? []), ...recurringIngredients])],
  };
}

function addDays(dateString: string, days: number): string {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isCompleteMealWeek(
  meals: Array<{ plan_date: string | null; meal_type: string }>,
  weekStart: string
): boolean {
  if (meals.length !== 28) return false;
  const expectedSlots = new Set<string>();
  for (let day = 0; day < 7; day += 1) {
    for (const mealType of MEAL_TYPES) expectedSlots.add(`${addDays(weekStart, day)}:${mealType}`);
  }
  const actualSlots = new Set(meals.map((meal) => `${meal.plan_date}:${meal.meal_type}`));
  return actualSlots.size === expectedSlots.size && [...expectedSlots].every((slot) => actualSlots.has(slot));
}

export function buildWeeklyCuisineSchedule(preferredCuisines: string[] = []): string[][] {
  const cuisines: string[] = [];
  for (const cuisine of [...preferredCuisines, ...DEFAULT_WEEKLY_CUISINES]) {
    const trimmed = cuisine.trim();
    if (!trimmed || cuisines.some((current) => current.toLowerCase() === trimmed.toLowerCase())) continue;
    cuisines.push(trimmed);
    if (cuisines.length === 7) break;
  }
  return Array.from({ length: 7 }, (_, day) =>
    MEAL_TYPES.map((_, slot) => cuisines[(day * MEAL_TYPES.length + slot) % cuisines.length]!)
  );
}

function weekBounds(dateString: string): { start: string; end: string } {
  const date = new Date(`${dateString}T12:00:00`);
  const sunday = new Date(date);
  sunday.setDate(date.getDate() - date.getDay());
  const saturday = new Date(sunday);
  saturday.setDate(sunday.getDate() + 6);
  return { start: sunday.toISOString().slice(0, 10), end: saturday.toISOString().slice(0, 10) };
}

async function generateAcceptedMeal(
  user_id: string,
  context: NonNullable<Awaited<ReturnType<typeof getUserAIContext>>>,
  mealType: "breakfast" | "lunch" | "dinner" | "snack",
  avoidMealNames: string[],
  regenerationFeedback?: string,
  requestedCuisine?: string,
  pantryOptions?: MealPantryOptions,
  budgetMeals: Array<{ ingredients?: unknown }> = [],
  reservation?: GroceryReservation,
  occurrences = 1
) {
  const avoidSet = new Set(avoidMealNames.map(normalizedMealName));
  let retryFeedback: string | undefined;
  let lastRejection = "meal format";
  const unavailable = new Set<string>();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const remaining = reservation ? remainingGroceries(budgetMeals, reservation).filter((item) => item.grams_remaining > 0 && !unavailable.has(item.name)) : [];
      const availableNames = remaining.map((item) => item.name);
      const ingredientLimits = reservation ? weeklyIngredientLimits(reservation, mealType).filter((limit) => availableNames.includes(limit.name)).map((limit) => ({
        ...limit, maxGrams: Math.min(limit.maxGrams, (remaining.find((item) => item.name === limit.name)?.grams_remaining ?? 0) / occurrences),
      })).filter((limit) => limit.maxGrams > 0) : undefined;
      if (reservation && !availableNames.length) { lastRejection = "groceries exhausted"; break; }
      const [candidate] = await generateMealsWithAI(context, [mealType], {
        avoidMealNames,
        regenerationFeedback: [
          regenerationFeedback, retryFeedback,
          `Already planned groceries: ${JSON.stringify(estimateWeeklyGroceries(budgetMeals).purchases)}. Reuse these packages before adding new purchases; the combined basket must stay under $65 for one person.`,
          reservation ? `The whole week's packages are reserved at $${reservation.total}. Do not add another ingredient or package. Remaining purchase-weight capacities: ${JSON.stringify(remaining)}. This recipe will be eaten ${occurrences} time(s); reserve BOTH portions if repeated. Spread these quantities across the remaining meals. Use exact ingredient names from this list, with dry/cooked descriptors where needed.` : undefined,
        ].filter(Boolean).join(" "),
        requestedCuisine,
        ...pantryOptions,
        ...(reservation ? {
          weeklyPantry: ingredientLimits!.map((limit) => limit.name),
          ingredientLimits,
          requiredPantryStaples: (pantryOptions?.requiredPantryStaples ?? []).filter((staple) =>
            availableNames.some((name) => normalizedMealName(name).includes(normalizedMealName(staple)) || normalizedMealName(staple).includes(normalizedMealName(name)))),
        } : {}),
      });
      if (!candidate || candidate.meal_type !== mealType) {
        retryFeedback = `Return exactly one ${mealType} meal with the required fields.`;
        continue;
      }
      if (!mealMatchesRequestedCuisine(candidate, requestedCuisine)) {
        lastRejection = "requested cuisine";
        retryFeedback = `The prior recipe was the wrong cuisine. Use exactly ${requestedCuisine}.`;
        continue;
      }
      if (avoidSet.has(normalizedMealName(candidate.meal_name))) {
        lastRejection = "duplicate recipe";
        retryFeedback = "The prior dish was already used. Make a distinct meal.";
        continue;
      }
      if (mealUsesExcludedFood(candidate, context.dietary_restrictions ?? [])) {
        lastRejection = "excluded ingredient";
        retryFeedback = "The prior recipe used an excluded food. Do not include excluded foods or their derivatives.";
        continue;
      }
      if (mealUsesCostlySpecialtyIngredient(candidate, requestedCuisine, regenerationFeedback)) {
        retryFeedback = "The prior recipe used a costly specialty ingredient for one use. Replace it with a common low-cost palette ingredient unless the user explicitly requested it or it is culturally important to this cuisine.";
        continue;
      }
      const ingredientTotals = new Map<string, number>();
      for (const ingredient of candidate.ingredients) ingredientTotals.set(ingredient.name, (ingredientTotals.get(ingredient.name) ?? 0) + ingredient.quantity);
      if (ingredientLimits && candidate.ingredients.some((ingredient) =>
        ingredient.name !== "tap water" && (
          ingredient.unit !== "g" || (ingredientTotals.get(ingredient.name) ?? 0) > (ingredientLimits.find((limit) => limit.name === ingredient.name)?.maxGrams ?? 0)
        ))) {
        lastRejection = "ingredient allocation";
        retryFeedback = "Use exact listed grocery names and gram amounts no greater than the per-serving allocations. Do not use a grocery more than once in the ingredient list.";
        continue;
      }
      const nextBasket = [...budgetMeals, ...Array.from({ length: occurrences }, () => candidate)];
      const basket = estimateWeeklyGroceries(nextBasket);
      if (!basket.withinBudget) {
        lastRejection = basket.unpriced.length ? `unpriced ingredient or unit: ${basket.unpriced.join(", ")}` : "weekly grocery cost";
        retryFeedback = basket.unpriced.length
          ? `Use only priced grocery ingredients and measurable units. Unpriced entries: ${basket.unpriced.join(", ")}. Replace these with medically appropriate staples from the list.`
          : `Whole packages for this recipe and the existing meals cost an estimated $${basket.total}, above $65. Reuse already purchased foods and remove new purchases. Do not reduce adequate portions or override dietary limits.`;
        continue;
      }
      if (reservation && !fitsReservedGroceries(nextBasket, reservation)) {
        lastRejection = `reserved groceries (${reservedGroceryViolations(nextBasket, reservation).join("; ")})`;
        const capacities = new Map(reservation.purchases.map((item) => [item.name, item.grams]));
        for (const item of basket.quantities) {
          if (item.grams > (capacities.get(item.name) ?? 0) + 0.01) unavailable.add(item.name);
        }
        retryFeedback = `The recipe exceeds remaining groceries. Do not use ${[...unavailable].join(", ")} in the replacement. Choose a substantial different recipe using the other listed ingredients rather than buying more packages.`;
        continue;
      }
      if (reservation) {
        const share = mealType === "breakfast" ? 0.25 : mealType === "snack" ? 0.15 : 0.3;
        const nutrientKeys = ["protein_g", "potassium_mg", "sodium_mg", "phosphorus_mg", "fluid_ml"] as const;
        const exceeded = nutrientKeys.filter((key) => {
          const limit = context.thresholds[`${key}_max` as keyof typeof context.thresholds];
          return limit != null && limit > 0 && candidate[key] > limit * share;
        });
        if (exceeded.length) {
          lastRejection = "per-meal nutrient targets";
          retryFeedback = `Adjust actual ingredient amounts, not just the reported values. This one-person ${mealType} exceeded: ${exceeded.map((key) => `${key} ${candidate[key]}; maximum ${Number(context.thresholds[`${key}_max` as keyof typeof context.thresholds]) * share}`).join("; ")}. Preserve adequate calories with permitted lower-protein ingredients.`;
          continue;
        }
      }
      if (pantryOptions?.requiredPantryStaples?.length && !mealUsesWeeklyPantryStaple(candidate, pantryOptions.requiredPantryStaples) && attempt < 3) {
        retryFeedback = "The prior recipe did not reuse a shared weekly pantry staple. Include at least one listed staple when medically and culturally appropriate; preserve any necessary exception.";
        continue;
      }
      const { meal: checkedMeal, warnings } = await makerCheckerMeal(user_id, candidate, context.thresholds);
      if (checkedMeal.review_needed || warnings.length > 0) {
        lastRejection = "nutrient limits";
        retryFeedback = `The previous recipe failed these checks: ${warnings.join("; ")}. Previous totals: protein ${candidate.protein_g}g, potassium ${candidate.potassium_mg}mg, sodium ${candidate.sodium_mg}mg, phosphorus ${candidate.phosphorus_mg}mg. Recalculate the ingredient amounts to stay below the explicit per-meal targets. Do not merely lower the reported numbers. Adjust protein-rich ingredients where necessary and use allowed lower-protein ingredients to preserve adequate meal calories, the required cuisine, and all food exclusions.`;
        continue;
      }
      return candidate;
    } catch (error) {
      reqSafeLogGenerationRetry(mealType, attempt, error);
      retryFeedback = error instanceof ZodError
        ? `The prior JSON had invalid fields: ${error.issues.map((issue) => issue.path.join(".")).join(", ")}. Fill every required field with a valid nonempty value.`
        : "The prior response could not be read as a complete meal. Return one complete valid JSON object.";
    }
  }
  throw new Error(`${mealType} could not pass validation (${lastRejection})`);
}

function reqSafeLogGenerationRetry(
  mealType: "breakfast" | "lunch" | "dinner" | "snack",
  attempt: number,
  error: unknown
): void {
  const message = error instanceof Error ? error.message : String(error);
  // Avoid logging raw AI output, which can contain user dietary information.
  if (process.env.NODE_ENV !== "test") {
    logger.warn(
      { mealType, attempt: attempt + 1, error: message.slice(0, 160) },
      "Retrying meal generation"
    );
  }
}

router.get("/meals", requireAuth, async (req, res) => {
  const { meal_type, cuisine_type, generate, date } = req.query;
  const user_id = req.user!.user_id;
  const shouldGenerate = generate === "true";

  const planDate = (typeof date === "string" && DATE_RE.test(date))
    ? date
    : new Date().toISOString().slice(0, 10);

  if (shouldGenerate) {
    const mealTypeFilter = (typeof meal_type === "string" && meal_type) || undefined;
    const result = await generateForDate(
      user_id,
      planDate,
      mealTypeFilter as "breakfast" | "lunch" | "dinner" | "snack" | undefined
    );
    if (result.success) {
      validateAndRespond(req, res, GetMealsResponseSchema, {
        meals: result.meals,
        count: result.meals.length,
        ai_generated: true,
        plan_date: planDate,
      });
    } else {
      res.status(500).json({ error: result.error ?? "AI meal generation failed. Please try again." });
    }
    return;
  }

  const dbMeals = await db
    .select()
    .from(mealsTable)
    .where(and(eq(mealsTable.user_id, user_id), eq(mealsTable.plan_date, planDate)))
    .orderBy(desc(mealsTable.created_at));

  let filtered = dbMeals;
  if (meal_type && typeof meal_type === "string") {
    filtered = filtered.filter((m) => m.meal_type === meal_type);
  }
  if (cuisine_type && typeof cuisine_type === "string") {
    filtered = filtered.filter((m) => m.cuisine_type?.toLowerCase() === cuisine_type.toLowerCase());
  }

  validateAndRespond(req, res, GetMealsResponseSchema, {
    meals: filtered,
    count: filtered.length,
    ai_generated: false,
    plan_date: planDate,
  });
});

router.get("/meals/week", requireAuth, async (req, res) => {
  const weekStart = typeof req.query["week_start"] === "string" ? req.query["week_start"] : "";
  if (!DATE_RE.test(weekStart)) {
    res.status(400).json({ error: "week_start must be a valid YYYY-MM-DD date" });
    return;
  }
  const user_id = req.user!.user_id;
  const bounds = weekBounds(weekStart);
  const meals = await db
    .select()
    .from(mealsTable)
    .where(and(eq(mealsTable.user_id, user_id), between(mealsTable.plan_date, bounds.start, bounds.end)))
    .orderBy(mealsTable.plan_date, mealsTable.meal_type);
  validateAndRespond(req, res, GetMealWeekResponseSchema, {
    meals,
    count: meals.length,
    week_start: bounds.start,
    complete: isCompleteMealWeek(meals, bounds.start),
    reused: true,
  });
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

    const typesToGenerate = singleMealType ? [singleMealType] : [...MEAL_TYPES];

    const bounds = weekBounds(planDate);
    const existingWeekMeals = await db
      .select({ meal_name: mealsTable.meal_name, ingredients: mealsTable.ingredients, plan_date: mealsTable.plan_date, meal_type: mealsTable.meal_type })
      .from(mealsTable)
      .where(and(eq(mealsTable.user_id, user_id), between(mealsTable.plan_date, bounds.start, bounds.end)));
    const avoidMealNames = existingWeekMeals.map((meal) => meal.meal_name);
    const pantryOptions = buildWeeklyPantry(context, context.top_cuisines?.length ? context.top_cuisines : [...DEFAULT_WEEKLY_CUISINES]);
    const prepared: Array<{ meal: Awaited<ReturnType<typeof generateMealsWithAI>>[number]; warnings: string[]; reviewNeeded?: boolean }> = [];
    for (const mealType of typesToGenerate) {
      let accepted = false;
      try {
        const retained = existingWeekMeals.filter((meal) => meal.plan_date !== planDate);
        const meal = await generateAcceptedMeal(user_id, context, mealType, avoidMealNames, undefined, undefined, pantryOptions, [...retained, ...prepared.map(({ meal }) => meal)]);
        prepared.push({ meal, warnings: [], reviewNeeded: false });
        avoidMealNames.push(meal.meal_name);
        accepted = true;
      } catch {
        accepted = false;
      }
      if (!accepted) return { success: false, error: `${mealType} could not pass dietary validation` };
    }

    if (prepared.length !== typesToGenerate.length) {
      return { success: false, error: "All meal types failed to generate" };
    }

    await db.delete(mealsTable).where(and(eq(mealsTable.user_id, user_id), eq(mealsTable.plan_date, planDate)));
    const inserted: Array<Record<string, unknown>> = [];
    for (const candidate of prepared) {
      const m = candidate.meal;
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
      inserted.push({ ...row, checker_warnings: candidate.warnings, review_needed: candidate.reviewNeeded });
    }
    return { success: true, meals: inserted };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}

router.post("/meals/generate-week", requireAuth, async (req, res) => {
  const parse = GenerateWeekSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "week_start must be a valid YYYY-MM-DD date" });
    return;
  }
  const user_id = req.user!.user_id;
  const bounds = weekBounds(parse.data.week_start);
  const existingMeals = await db
    .select()
    .from(mealsTable)
    .where(and(eq(mealsTable.user_id, user_id), between(mealsTable.plan_date, bounds.start, bounds.end)))
    .orderBy(mealsTable.plan_date, mealsTable.meal_type);
  if (!parse.data.replace_existing && isCompleteMealWeek(existingMeals, bounds.start)) {
    validateAndRespond(req, res, GenerateMealWeekResponseSchema, {
      meals: existingMeals,
      count: existingMeals.length,
      week_start: bounds.start,
      complete: true,
      reused: true,
    });
    return;
  }
  const context = await getUserAIContext(user_id, false, true);
  if (!context) {
    res.status(400).json({ error: "User profile not found" });
    return;
  }
  const generated: Array<Awaited<ReturnType<typeof generateMealsWithAI>>[number] & { plan_date: string }> = [];
  const avoidNames: string[] = [];
  const cuisineSchedule = buildWeeklyCuisineSchedule(context.top_cuisines);
  try {
    const reservation = reserveWeeklyGroceries((name) =>
      !(context.dietary_restrictions ?? []).some((restriction) => restrictionMatchesIngredient(name, restriction)));
    const weeklyPantry = reservation.purchases.map((purchase) => purchase.name);
    const palette: MealPantryOptions = {
      weeklyPantry,
      requiredPantryStaples: SHARED_WEEKLY_STAPLES.filter((staple) =>
        weeklyPantry.some((name) => normalizedMealName(name).includes(normalizedMealName(staple)))),
    };
    // Independent slots have their own ingredient allocations. Draft them in
    // bounded batches, then reconcile and persist the complete week atomically.
    const weekDrafts = new Map<number, Awaited<ReturnType<typeof generateMealsWithAI>>[number]>();
    const uniqueSlots = Array.from({ length: 28 }, (_, slot) => slot).filter((slot) => WEEKLY_REPEAT_SOURCES[slot] === undefined);
    for (let batch = 0; batch < uniqueSlots.length; batch += 6) {
      await Promise.all(uniqueSlots.slice(batch, batch + 6).map(async (slotIndex) => {
        const day = Math.floor(slotIndex / MEAL_TYPES.length);
        const slot = slotIndex % MEAL_TYPES.length;
        const draft = await generateAcceptedMeal(
          user_id, context, MEAL_TYPES[slot]!, [], undefined,
          cuisineSchedule[day]![slot], palette, [], reservation, recipeOccurrences(slotIndex)
        );
        weekDrafts.set(slotIndex, draft);
      }));
    }
    for (let day = 0; day < 7; day += 1) {
      const date = new Date(`${bounds.start}T12:00:00`);
      date.setDate(date.getDate() + day);
      const planDate = date.toISOString().slice(0, 10);
      const dayMeals: Awaited<ReturnType<typeof generateMealsWithAI>> = [];
      const drafts = await Promise.all(MEAL_TYPES.map(async (mealType, slot) => {
          const slotIndex = day * MEAL_TYPES.length + slot;
          const repeatSource = WEEKLY_REPEAT_SOURCES[slotIndex];
          if (repeatSource !== undefined) {
            const original = generated[repeatSource];
            if (!original || original.meal_type !== mealType) throw new Error("A planned repeated meal was unavailable.");
            return { ...original };
          }
          const draft = weekDrafts.get(slotIndex);
          if (!draft) throw new Error("A weekly meal draft was unavailable.");
          return draft;
      }));
      // Drafts can run concurrently, but acceptance always reconciles against
      // the updated basket, including future servings of repeated recipes.
      for (const [slot, mealType] of MEAL_TYPES.entries()) {
          const slotIndex = day * MEAL_TYPES.length + slot;
          const previousMeals = [...generated, ...dayMeals];
          const budgetMeals = reserveScheduledMeals(previousMeals);
          let accepted = drafts[slot]!;
          if (WEEKLY_REPEAT_SOURCES[slotIndex] === undefined && (
            previousMeals.some((meal) => normalizedMealName(meal.meal_name) === normalizedMealName(accepted.meal_name)) ||
            !fitsReservedGroceries([...budgetMeals, ...Array.from({ length: recipeOccurrences(slotIndex) }, () => accepted)], reservation)
          )) {
            accepted = await generateAcceptedMeal(
              user_id, context, mealType, previousMeals.map((meal) => meal.meal_name),
              "The other meals have now been accepted. Reconcile this recipe with the remaining groceries; do not introduce new packages.",
              cuisineSchedule[day]![slot], mergeReusablePantry(palette, previousMeals),
              budgetMeals, reservation, recipeOccurrences(slotIndex)
            );
          }
          dayMeals.push(accepted);
      }
      const uniqueDayNames = new Set(dayMeals.map((meal) => normalizedMealName(meal.meal_name)));
      if (uniqueDayNames.size !== dayMeals.length || !fitsReservedGroceries(reserveScheduledMeals([...generated, ...dayMeals]), reservation)) {
        throw new Error(`The meals for ${planDate} could not be reconciled with the reserved groceries.`);
      }
      if (dayMeals.length !== MEAL_TYPES.length) throw new Error(`A distinct set of meals within the grocery budget could not be generated for ${planDate}`);
      for (const meal of dayMeals) {
        avoidNames.push(meal.meal_name);
        generated.push({ ...meal, plan_date: planDate });
      }
    }

    for (let repair = 0; repair < 6 && !weeklyStaplesAreReused(generated); repair++) {
      const underused = underusedWeeklyStaples(generated);
      const index = generated.findIndex((meal, slot) => WEEKLY_REPEAT_SOURCES[slot] === undefined && meal.ingredients.some((ingredient) => underused.some((pack) => pack.pattern.test(ingredient.name.toLowerCase()))));
      if (index < 0) break;
      const original = generated[index]!;
      const otherMeals = generated.filter((_, i) => i !== index && WEEKLY_REPEAT_SOURCES[i] !== index);
      const replacement = await generateAcceptedMeal(
        user_id, context, original.meal_type, generated.map((meal) => meal.meal_name),
        `Avoid these one-off bulk purchases entirely: ${underused.map((pack) => pack.name).join(", ")}. Use already recurring ingredients to make a substantial different meal without new bulk purchases.`,
        original.cuisine_type, mergeReusablePantry(palette, otherMeals), otherMeals, reservation, recipeOccurrences(index)
      );
      generated[index] = { ...replacement, plan_date: original.plan_date };
      for (const [target, source] of Object.entries(WEEKLY_REPEAT_SOURCES)) {
        if (source === index) generated[Number(target)] = { ...replacement, plan_date: generated[Number(target)]!.plan_date };
      }
    }
    if (!estimateWeeklyGroceries(generated).withinBudget || !fitsReservedGroceries(generated, reservation) || !weeklyStaplesAreReused(generated)) {
      throw new Error("The recipes could not form a medically suitable week with shared staple packages under the estimated $65 grocery limit. Your previous meals have not been changed.");
    }
    const persisted = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${user_id}:${bounds.start}`}))`);
      const completedWhileGenerating = await tx
        .select()
        .from(mealsTable)
        .where(and(eq(mealsTable.user_id, user_id), between(mealsTable.plan_date, bounds.start, bounds.end)))
        .orderBy(mealsTable.plan_date, mealsTable.meal_type);
      if (!parse.data.replace_existing && isCompleteMealWeek(completedWhileGenerating, bounds.start)) {
        return { meals: completedWhileGenerating, reused: true };
      }
      await tx.delete(mealsTable).where(and(eq(mealsTable.user_id, user_id), between(mealsTable.plan_date, bounds.start, bounds.end)));
      const meals = await tx.insert(mealsTable).values(generated.map((meal) => ({ ...meal, user_id }))).returning();
      return { meals, reused: false };
    });
    validateAndRespond(req, res, GenerateMealWeekResponseSchema, {
      meals: persisted.meals,
      count: persisted.meals.length,
      week_start: bounds.start,
      complete: true,
      reused: persisted.reused,
    }, persisted.reused ? 200 : 201);
  } catch (error) {
    req.log.warn({ error: error instanceof Error ? error.message : String(error) }, "Weekly meal generation failed validation");
    res.status(422).json({ error: "Couldn't create a complete week within your food limits and the estimated $65 grocery budget. Your existing meals were kept." });
  }
});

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

  validateAndRespond(req, res, GetMealsResponseSchema, {
    meals: favorites,
    meal_preferences: Array.from(latestByMeal.values()).map(({ meal, liked }) => ({ meal_id: meal.meal_id, liked })),
    count: favorites.length,
    ai_generated: false,
    plan_date: new Date().toISOString().slice(0, 10),
  });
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

  validateAndRespond(req, res, CreateMealResponseSchema, { message: "Meal created", meal }, 201);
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

  validateAndRespond(
    req,
    res,
    MealPreferenceResponseSchema,
    { message: liked ? "Meal liked" : "Meal disliked", preference: pref },
    201
  );
});

const SwapMealSchema = z.object({
  replacement_meal_id: z.string().uuid().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cuisine: z.string().trim().min(2).max(50).optional(),
  suggestion: z.string().trim().min(2).max(200).optional(),
}).superRefine((data, ctx) => {
  if (!data.replacement_meal_id && !data.suggestion) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Tell us what you are craving.",
    });
  }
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
    const bounds = weekBounds(targetDate);
    const weekMeals = await db.select().from(mealsTable).where(and(
      eq(mealsTable.user_id, user_id), between(mealsTable.plan_date, bounds.start, bounds.end)
    ));
    const nextWeek = [...weekMeals.filter((meal) => meal.meal_id !== meal_id), repMeal];
    if (!estimateWeeklyGroceries(nextWeek).withinBudget || (nextWeek.length === 28 && !weeklyStaplesAreReused(nextWeek))) {
      res.status(422).json({ error: "This saved recipe does not fit the week's estimated $65 grocery basket with shared ingredients. Try another meal." });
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

    validateAndRespond(
      req,
      res,
      SwapMealResponseSchema,
      { message: "Meal swapped with favorite", meal: newMeal, replaced_meal_id: meal_id },
      201
    );
    return;
  }

  const context = await getUserAIContext(user_id, false, true);
  if (!context) {
    res.status(400).json({ error: "User profile not found" });
    return;
  }

  try {
    const bounds = weekBounds(targetDate);
    const otherMeals = await db
      .select({ meal_id: mealsTable.meal_id, meal_name: mealsTable.meal_name, ingredients: mealsTable.ingredients })
      .from(mealsTable)
      .where(and(eq(mealsTable.user_id, user_id), between(mealsTable.plan_date, bounds.start, bounds.end)));
    const aiMeal = await generateAcceptedMeal(
      user_id,
      context,
      existingMeal.meal_type,
      otherMeals.map((meal) => meal.meal_name),
      `The user is craving or suggesting: ${parse.data.suggestion}. Create a recognizably satisfying but medically safe version.`,
      parse.data.cuisine ?? existingMeal.cuisine_type ?? undefined,
      mergeReusablePantry(
        buildWeeklyPantry(context, [parse.data.cuisine ?? existingMeal.cuisine_type ?? "", ...(context.top_cuisines ?? [])]),
        otherMeals
      ),
      otherMeals.filter((meal) => meal.meal_id !== existingMeal.meal_id)
    );
    if (otherMeals.length === 28 && !weeklyStaplesAreReused([...otherMeals.filter((meal) => meal.meal_id !== meal_id), aiMeal])) {
      throw new Error("The replacement would buy a bulk grain for only one or two meals. Choose ingredients already used this week.");
    }
    const checkedMeal = { ...aiMeal, review_needed: false };
    const warnings: string[] = [];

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

    validateAndRespond(
      req,
      res,
      SwapMealResponseSchema,
      {
        message: "Meal swapped with AI-generated replacement",
        meal: { ...newMeal, checker_warnings: warnings, review_needed: checkedMeal.review_needed },
        replaced_meal_id: meal_id,
      },
      201
    );
  } catch {
    res.status(500).json({ error: "AI meal generation failed. Please try again." });
  }
});

router.post("/meals/:meal_id/regenerate", requireAuth, async (req, res) => {
  const meal_id = String(req.params["meal_id"]);
  const user_id = req.user!.user_id;
  const parse = RegenerateMealSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Tell us what you want changed (3–300 characters)." });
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

  const context = await getUserAIContext(user_id, false, true);
  if (!context) {
    res.status(400).json({ error: "User profile not found" });
    return;
  }

  try {
    const bounds = weekBounds(existingMeal.plan_date ?? new Date().toISOString().slice(0, 10));
    const otherMeals = await db
      .select({ meal_id: mealsTable.meal_id, meal_name: mealsTable.meal_name, ingredients: mealsTable.ingredients })
      .from(mealsTable)
      .where(and(eq(mealsTable.user_id, user_id), between(mealsTable.plan_date, bounds.start, bounds.end)));
    const aiMeal = await generateAcceptedMeal(
      user_id,
      context,
      existingMeal.meal_type,
      otherMeals.map((meal) => meal.meal_name),
      parse.data.feedback,
      existingMeal.cuisine_type ?? undefined,
      mergeReusablePantry(
        buildWeeklyPantry(context, [existingMeal.cuisine_type ?? "", ...(context.top_cuisines ?? [])]),
        otherMeals
      ),
      otherMeals.filter((meal) => meal.meal_id !== existingMeal.meal_id)
    );
    if (otherMeals.length === 28 && !weeklyStaplesAreReused([...otherMeals.filter((meal) => meal.meal_id !== meal_id), aiMeal])) {
      throw new Error("The replacement would buy a bulk grain for only one or two meals. Choose ingredients already used this week.");
    }
    const warnings: string[] = [];
    const checkedMeal = { ...aiMeal, review_needed: false };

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

    validateAndRespond(
      req,
      res,
      RegenerateMealResponseSchema,
      {
        message: "Meal regenerated",
        meal: { ...newMeal, checker_warnings: warnings, review_needed: checkedMeal.review_needed },
        replaced_meal_id: meal_id,
      },
      201
    );
  } catch {
    res.status(500).json({ error: "AI meal generation failed. Please try again." });
  }
});

export default router;
