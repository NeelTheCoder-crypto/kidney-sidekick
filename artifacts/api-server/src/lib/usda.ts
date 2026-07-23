const USDA_BASE = "https://api.nal.usda.gov/fdc/v1";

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
  ingredients_detail: USDAIngredientResult[];
}

interface USDAFood {
  description: string;
  foodNutrients: Array<{ nutrientId: number; value: number }>;
}

async function searchIngredient(name: string): Promise<{ matchName: string; per100g: Record<string, number> } | null> {
  const apiKey = process.env.USDA_API_KEY;
  if (!apiKey) return null;

  const trySearch = async (url: string): Promise<USDAFood | null> => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return null;
      const data = await res.json() as { foods?: USDAFood[] };
      return data.foods?.[0] ?? null;
    } catch {
      return null;
    }
  };

  const encoded = encodeURIComponent(name);
  const food =
    (await trySearch(`${USDA_BASE}/foods/search?query=${encoded}&api_key=${apiKey}&pageSize=3&dataType=Foundation,SR%20Legacy`)) ??
    (await trySearch(`${USDA_BASE}/foods/search?query=${encoded}&api_key=${apiKey}&pageSize=3`));

  if (!food) return null;

  const getNutrient = (id: number) => food.foodNutrients.find((n) => n.nutrientId === id)?.value ?? 0;

  return {
    matchName: food.description,
    per100g: {
      calories: getNutrient(NUTRIENT_IDS.calories),
      protein_g: getNutrient(NUTRIENT_IDS.protein_g),
      sodium_mg: getNutrient(NUTRIENT_IDS.sodium_mg),
      potassium_mg: getNutrient(NUTRIENT_IDS.potassium_mg),
      phosphorus_mg: getNutrient(NUTRIENT_IDS.phosphorus_mg),
      water_g: getNutrient(NUTRIENT_IDS.water_g),
    },
  };
}

export async function lookupMealNutrients(
  ingredients: Array<{ ingredient: string; amount_g: number }>
): Promise<USDAMealTotals> {
  const results = await Promise.all(
    ingredients.map(async ({ ingredient, amount_g }): Promise<USDAIngredientResult> => {
      const match = await searchIngredient(ingredient);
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

  return {
    ...totals,
    usda_coverage: ingredients.length > 0 ? matched / ingredients.length : 0,
    ingredients_detail: results,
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
