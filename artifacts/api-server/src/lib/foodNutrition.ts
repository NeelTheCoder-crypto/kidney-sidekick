import { FOOD_DATABASE } from "@workspace/food-db";
import { decomposeFoodForUSDA } from "./ai";
import {
  computeBaseRating,
  lookupMealNutrients,
  scaleUSDANutrients,
  searchUSDAFood,
} from "./usda";

export type USDADataSource = "usda" | "usda+ai" | "unavailable";

export interface FoodNutritionResolution {
  found: boolean;
  food_name: string;
  servings: number;
  serving_label: string | null;
  nutrients: {
    calories: number;
    protein_g: number;
    potassium_mg: number;
    sodium_mg: number;
    phosphorus_mg: number;
    fluid_ml: number;
  } | null;
  base_rating: "Green" | "Yellow" | "Red";
  nutrition_source: "Curated Food Database" | "USDA FoodData Central" | "USDA Ingredient Estimate" | "Unavailable";
  data_source: USDADataSource | "curated";
  explanation: string;
  portion_guidance: string;
}

function roundScaled(value: number, servings: number, whole = false): number {
  const scaled = value * servings;
  return whole ? Math.round(scaled) : Math.round(scaled * 10) / 10;
}

function scaleTotals(
  nutrients: NonNullable<FoodNutritionResolution["nutrients"]>,
  servings: number
): NonNullable<FoodNutritionResolution["nutrients"]> {
  return {
    calories: roundScaled(nutrients.calories, servings),
    protein_g: roundScaled(nutrients.protein_g, servings),
    potassium_mg: roundScaled(nutrients.potassium_mg, servings, true),
    sodium_mg: roundScaled(nutrients.sodium_mg, servings, true),
    phosphorus_mg: roundScaled(nutrients.phosphorus_mg, servings, true),
    fluid_ml: roundScaled(nutrients.fluid_ml, servings, true),
  };
}

function unavailable(foodName: string, servings: number): FoodNutritionResolution {
  return {
    found: false,
    food_name: foodName,
    servings,
    serving_label: null,
    nutrients: null,
    base_rating: "Yellow",
    nutrition_source: "Unavailable",
    data_source: "unavailable",
    explanation: `Reliable USDA nutrient data could not be found for "${foodName}".`,
    portion_guidance: "Try a more specific food description or consult your renal dietitian.",
  };
}

function normalizeExactName(value: string): string {
  return value.trim().toLowerCase().replace(/[_\s]+/g, " ");
}

function getCuratedFoodEntry(name: string): (typeof FOOD_DATABASE)[string] | undefined {
  const normalizedName = normalizeExactName(name);
  const entry = Object.entries(FOOD_DATABASE).find(
    ([key]) => normalizeExactName(key) === normalizedName
  );
  return entry?.[1];
}

export async function resolveFoodNutrition(
  foodName: string,
  servings = 1
): Promise<FoodNutritionResolution> {
  const normalizedName = foodName.trim();
  if (!normalizedName || !Number.isFinite(servings) || servings <= 0) {
    return unavailable(foodName, servings);
  }

  // Prefer a stable, portion-defined database entry over a fuzzy USDA search result.
  // This keeps repeated checks for known foods from switching between USDA records
  // (for example, cooked and uncooked rice) as search result ordering changes.
  const curatedEntry = getCuratedFoodEntry(normalizedName);
  if (curatedEntry) {
    const nutrients = scaleTotals(
      {
        calories: curatedEntry.calories,
        protein_g: curatedEntry.protein_g,
        potassium_mg: curatedEntry.potassium_mg,
        sodium_mg: curatedEntry.sodium_mg,
        phosphorus_mg: curatedEntry.phosphorus_mg,
        fluid_ml: curatedEntry.fluid_ml,
      },
      servings
    );
    return {
      found: true,
      food_name: normalizedName,
      servings,
      serving_label: curatedEntry.serving_label,
      nutrients,
      base_rating: computeBaseRating(nutrients),
      nutrition_source: "Curated Food Database",
      data_source: "curated",
      explanation: curatedEntry.explanation,
      portion_guidance: curatedEntry.portion_guidance,
    };
  }

  const direct = await searchUSDAFood(normalizedName, true);
  if (direct) {
    const exactName = normalizeExactName(normalizedName);
    const servingHint = getCuratedFoodEntry(exactName);
    const servingSizeG = servingHint?.serving_size_g ?? direct.servingSizeG ?? 100;
    const nutrients = scaleTotals(scaleUSDANutrients(direct, servingSizeG), servings);
    return {
      found: true,
      food_name: normalizedName,
      servings,
      serving_label:
        servingHint?.serving_label ??
        direct.servingLabel ??
        `1 serving (${Math.round(servingSizeG)}g)`,
      nutrients,
      base_rating: computeBaseRating(nutrients),
      nutrition_source: "USDA FoodData Central",
      data_source: "usda",
      explanation: `Nutrients are calculated from the USDA FoodData Central match "${direct.matchName}".`,
      portion_guidance: servingHint?.portion_guidance ?? `One serving is approximately ${Math.round(servingSizeG)}g.`,
    };
  }

  try {
    const decomposition = await decomposeFoodForUSDA(normalizedName);
    const ingredients = Array.isArray(decomposition.ingredients)
      ? decomposition.ingredients.filter(
          (item) =>
            typeof item?.ingredient === "string" &&
            item.ingredient.trim().length > 0 &&
            Number.isFinite(item.amount_g) &&
            item.amount_g > 0 &&
            item.amount_g <= 2000
        )
      : [];
    if (ingredients.length === 0 || ingredients.length > 30) return unavailable(normalizedName, servings);

    const totals = await lookupMealNutrients(ingredients);
    if (totals.usda_coverage < 0.7 || totals.usda_weight_coverage < 0.8) {
      return unavailable(normalizedName, servings);
    }

    const nutrients = scaleTotals(
      {
        calories: totals.calories,
        protein_g: totals.protein_g,
        potassium_mg: totals.potassium_mg,
        sodium_mg: totals.sodium_mg,
        phosphorus_mg: totals.phosphorus_mg,
        fluid_ml: totals.fluid_ml,
      },
      servings
    );
    const matchedNames = totals.ingredients_detail
      .filter((item) => item.from_usda && item.usda_match)
      .map((item) => item.usda_match)
      .slice(0, 4);
    const estimatedRating = computeBaseRating(nutrients);

    return {
      found: true,
      food_name: normalizedName,
      servings,
      serving_label:
        decomposition.serving_label ||
        `1 serving (approximately ${Math.round(decomposition.total_weight_g)}g)`,
      nutrients,
      // AI chooses the ingredient decomposition and serving weights. Keep those
      // estimates from ever being presented as Green; only a direct or curated
      // stable nutrition record can produce a Green rating.
      base_rating: estimatedRating === "Red" ? "Red" : "Yellow",
      nutrition_source: "USDA Ingredient Estimate",
      data_source: "usda+ai",
      explanation: `AI identified the ingredients and serving weights; nutrient values were summed from USDA matches${matchedNames.length ? ` including ${matchedNames.join(", ")}` : ""}. Because the ingredient breakdown is estimated, this result is rated at least moderate.`,
      portion_guidance:
        decomposition.portion_guidance || "Use the listed standard serving as an estimate.",
    };
  } catch (error) {
    console.warn("[foodNutrition] USDA ingredient resolution failed", {
      foodName: normalizedName,
      error: error instanceof Error ? error.message : String(error),
    });
    return unavailable(normalizedName, servings);
  }
}