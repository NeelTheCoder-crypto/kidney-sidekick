const USDA_BASE = "https://api.nal.usda.gov/fdc/v1";
const CACHE_TTL_MS = 60 * 60 * 1000;

const NUTRIENT_IDS = {
  calories: 1008,
  protein_g: 1003,
  sodium_mg: 1093,
  potassium_mg: 1092,
  phosphorus_mg: 1091,
  water_g: 1051,
} as const;

export interface USDAIngredientResult {
  ingredient: string;
  amount_g: number;
  usda_match: string | null;
  from_usda: boolean;
  nutrients: {
    calories: number;
    protein_g: number;
    sodium_mg: number;
    potassium_mg: number;
    phosphorus_mg: number;
    fluid_ml: number;
  };
}

export interface USDAMealTotals {
  calories: number;
  protein_g: number;
  sodium_mg: number;
  potassium_mg: number;
  phosphorus_mg: number;
  fluid_ml: number;
  usda_coverage: number;
  usda_weight_coverage: number;
  ingredients_detail: USDAIngredientResult[];
}

interface USDAFood {
  fdcId?: number;
  description: string;
  foodNutrients: Array<{ nutrientId: number; value: number }>;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
}

export interface USDAFoodMatch {
  fdcId: number | null;
  matchName: string;
  servingSizeG: number | null;
  servingLabel: string | null;
  per100g: {
    calories: number;
    protein_g: number;
    sodium_mg: number;
    potassium_mg: number;
    phosphorus_mg: number;
    water_g: number;
  };
}

const searchCache = new Map<string, { expiresAt: number; value: USDAFoodMatch | null }>();

function normalize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1)
    .map((token) => (token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token));
}

function matchScore(query: string, description: string): number {
  const queryTokens = normalize(query);
  const descriptionList = normalize(description);
  const descriptionTokens = new Set(descriptionList);
  if (queryTokens.length === 0) return 0;
  const coverage = queryTokens.filter((token) => descriptionTokens.has(token)).length / queryTokens.length;
  const startsWithQuery = queryTokens.every((token, index) => descriptionList[index] === token);
  const firstTokenMatches = descriptionList[0] === queryTokens[0];
  const transformedTerms = new Set([
    "dried",
    "dehydrated",
    "juice",
    "pie",
    "croissant",
    "canned",
    "sauce",
    "jam",
    "jelly",
    "concentrate",
    "frozen",
  ]);
  const unrequestedTransforms = descriptionList.filter(
    (token) => transformedTerms.has(token) && !queryTokens.includes(token)
  ).length;
  return coverage + (startsWithQuery ? 0.5 : firstTokenMatches ? 0.2 : 0) - unrequestedTransforms * 0.5;
}

function compareRankedFoods(
  a: { food: USDAFood; score: number },
  b: { food: USDAFood; score: number }
): number {
  if (a.score !== b.score) return b.score - a.score;
  const aDescription = a.food.description.trim().toLowerCase();
  const bDescription = b.food.description.trim().toLowerCase();
  if (aDescription !== bDescription) return aDescription < bDescription ? -1 : 1;
  const aId = a.food.fdcId ?? Number.MAX_SAFE_INTEGER;
  const bId = b.food.fdcId ?? Number.MAX_SAFE_INTEGER;
  if (aId !== bId) return aId - bId;
  const aNutrients = a.food.foodNutrients
    .map(({ nutrientId, value }) => `${nutrientId}:${value}`)
    .sort()
    .join("|");
  const bNutrients = b.food.foodNutrients
    .map(({ nutrientId, value }) => `${nutrientId}:${value}`)
    .sort()
    .join("|");
  if (aNutrients !== bNutrients) return aNutrients < bNutrients ? -1 : 1;
  return a.food.description < b.food.description ? -1 : a.food.description > b.food.description ? 1 : 0;
}

function hasCoreNutrients(food: USDAFood): boolean {
  const ids = new Set(food.foodNutrients.map((nutrient) => nutrient.nutrientId));
  return [
    NUTRIENT_IDS.calories,
    NUTRIENT_IDS.protein_g,
    NUTRIENT_IDS.sodium_mg,
    NUTRIENT_IDS.potassium_mg,
    NUTRIENT_IDS.phosphorus_mg,
  ].every((id) => ids.has(id));
}

function toServingSizeG(food: USDAFood): number | null {
  if (food.servingSize == null || !Number.isFinite(food.servingSize) || food.servingSize <= 0) return null;
  const unit = food.servingSizeUnit?.toLowerCase();
  if (!unit || unit === "g" || unit === "gram" || unit === "grams") return food.servingSize;
  if (unit === "oz" || unit === "ounce" || unit === "ounces") return food.servingSize * 28.3495;
  return null;
}

export async function searchUSDAFood(name: string, requireStrongMatch = false): Promise<USDAFoodMatch | null> {
  const apiKey = process.env.USDA_API_KEY;
  if (!apiKey) return null;

  const cacheKey = `${requireStrongMatch ? "strong" : "loose"}:${name.trim().toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const trySearch = async (url: string): Promise<USDAFood[]> => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return [];
      const data = await res.json() as { foods?: USDAFood[] };
      return data.foods ?? [];
    } catch {
      return [];
    }
  };

  const encoded = encodeURIComponent(name);
  const [genericFoods, allFoods] = await Promise.all([
    trySearch(
      `${USDA_BASE}/foods/search?query=${encoded}&api_key=${apiKey}&pageSize=20&dataType=Foundation,SR%20Legacy`
    ),
    trySearch(`${USDA_BASE}/foods/search?query=${encoded}&api_key=${apiKey}&pageSize=20`),
  ]);
  const foods = [...genericFoods, ...allFoods].filter(
    (food, index, list) =>
      hasCoreNutrients(food) &&
      list.findIndex((candidate) => candidate.fdcId === food.fdcId) === index
  );

  const ranked = foods
    .map((food) => ({ food, score: matchScore(name, food.description) }))
    // USDA may return equally-scored records in varying API order. Use stable
    // descriptive and identifier tie-breakers so the selected nutrition record
    // does not depend on response ordering.
    .sort(compareRankedFoods);
  const best = ranked[0];
  if (!best || (requireStrongMatch && best.score < 1.2)) {
    searchCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value: null });
    return null;
  }
  const food = best.food;

  const getNutrient = (id: number) => food.foodNutrients.find((n) => n.nutrientId === id)?.value ?? 0;

  const result: USDAFoodMatch = {
    fdcId: food.fdcId ?? null,
    matchName: food.description,
    servingSizeG: toServingSizeG(food),
    servingLabel: food.householdServingFullText ?? null,
    per100g: {
      calories: getNutrient(NUTRIENT_IDS.calories),
      protein_g: getNutrient(NUTRIENT_IDS.protein_g),
      sodium_mg: getNutrient(NUTRIENT_IDS.sodium_mg),
      potassium_mg: getNutrient(NUTRIENT_IDS.potassium_mg),
      phosphorus_mg: getNutrient(NUTRIENT_IDS.phosphorus_mg),
      water_g: getNutrient(NUTRIENT_IDS.water_g),
    },
  };
  searchCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value: result });
  return result;
}

export async function lookupMealNutrients(
  ingredients: Array<{ ingredient: string; amount_g: number }>
): Promise<USDAMealTotals> {
  const results = await Promise.all(
    ingredients.map(async ({ ingredient, amount_g }): Promise<USDAIngredientResult> => {
      const match = await searchUSDAFood(ingredient);
      if (!match) {
        return {
          ingredient,
          amount_g,
          usda_match: null,
          from_usda: false,
          nutrients: { calories: 0, protein_g: 0, sodium_mg: 0, potassium_mg: 0, phosphorus_mg: 0, fluid_ml: 0 },
        };
      }
      const s = amount_g / 100;
      return {
        ingredient,
        amount_g,
        usda_match: match.matchName,
        from_usda: true,
        nutrients: {
          calories:      Math.round(match.per100g.calories     * s * 10) / 10,
          protein_g:     Math.round(match.per100g.protein_g    * s * 10) / 10,
          sodium_mg:     Math.round(match.per100g.sodium_mg    * s * 10) / 10,
          potassium_mg:  Math.round(match.per100g.potassium_mg * s * 10) / 10,
          phosphorus_mg: Math.round(match.per100g.phosphorus_mg* s * 10) / 10,
          fluid_ml:      Math.round(match.per100g.water_g      * s * 10) / 10,
        },
      };
    })
  );

  const totals = results.reduce(
    (acc, r) => ({
      calories:      acc.calories      + r.nutrients.calories,
      protein_g:     acc.protein_g     + r.nutrients.protein_g,
      sodium_mg:     acc.sodium_mg     + r.nutrients.sodium_mg,
      potassium_mg:  acc.potassium_mg  + r.nutrients.potassium_mg,
      phosphorus_mg: acc.phosphorus_mg + r.nutrients.phosphorus_mg,
      fluid_ml:      acc.fluid_ml      + r.nutrients.fluid_ml,
    }),
    { calories: 0, protein_g: 0, sodium_mg: 0, potassium_mg: 0, phosphorus_mg: 0, fluid_ml: 0 }
  );

  const matched = results.filter((r) => r.from_usda).length;
  const totalWeight = results.reduce((sum, r) => sum + Math.max(0, r.amount_g), 0);
  const matchedWeight = results
    .filter((r) => r.from_usda)
    .reduce((sum, r) => sum + Math.max(0, r.amount_g), 0);

  return {
    ...totals,
    usda_coverage: ingredients.length > 0 ? matched / ingredients.length : 0,
    usda_weight_coverage: totalWeight > 0 ? matchedWeight / totalWeight : 0,
    ingredients_detail: results,
  };
}

export function scaleUSDANutrients(match: USDAFoodMatch, amountG: number) {
  const scale = amountG / 100;
  return {
    calories: Math.round(match.per100g.calories * scale * 10) / 10,
    protein_g: Math.round(match.per100g.protein_g * scale * 10) / 10,
    sodium_mg: Math.round(match.per100g.sodium_mg * scale * 10) / 10,
    potassium_mg: Math.round(match.per100g.potassium_mg * scale * 10) / 10,
    phosphorus_mg: Math.round(match.per100g.phosphorus_mg * scale * 10) / 10,
    fluid_ml: Math.round(match.per100g.water_g * scale * 10) / 10,
  };
}

export function computeBaseRating(
  nutrients: { sodium_mg: number; potassium_mg: number; phosphorus_mg: number }
): "Green" | "Yellow" | "Red" {
  const { sodium_mg, potassium_mg, phosphorus_mg } = nutrients;
  if (sodium_mg > 1200 || potassium_mg > 1000 || phosphorus_mg > 450) return "Red";
  if (sodium_mg > 600  || potassium_mg > 700  || phosphorus_mg > 250)  return "Yellow";
  return "Green";
}
