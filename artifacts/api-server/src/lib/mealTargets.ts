export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

export const MEAL_PROPORTIONS: Record<MealSlot, number> = {
  breakfast: 0.25,
  lunch:     0.30,
  dinner:    0.35,
  snack:     0.10,
};

export const MEAL_LABELS: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch:     "Lunch",
  dinner:    "Dinner",
  snack:     "Snack",
};

export interface NutrientBudget {
  calories?:      number | null;
  protein_g?:     number | null;
  potassium_mg?:  number | null;
  sodium_mg?:     number | null;
  phosphorus_mg?: number | null;
  fluid_ml?:      number | null;
}

export interface DailyThresholds {
  calories_max?:      number | null;
  protein_g_max?:     number | null;
  potassium_mg_max?:  number | null;
  sodium_mg_max?:     number | null;
  phosphorus_mg_max?: number | null;
  fluid_ml_max?:      number | null;
}

export function computeMealTarget(thresholds: DailyThresholds, slot: MealSlot): NutrientBudget {
  const p = MEAL_PROPORTIONS[slot];
  return {
    calories:      thresholds.calories_max      != null ? Math.round(thresholds.calories_max      * p)         : null,
    protein_g:     thresholds.protein_g_max     != null ? Math.round(thresholds.protein_g_max     * p * 10) / 10 : null,
    potassium_mg:  thresholds.potassium_mg_max  != null ? Math.round(thresholds.potassium_mg_max  * p)         : null,
    sodium_mg:     thresholds.sodium_mg_max     != null ? Math.round(thresholds.sodium_mg_max     * p)         : null,
    phosphorus_mg: thresholds.phosphorus_mg_max != null ? Math.round(thresholds.phosphorus_mg_max * p)         : null,
    fluid_ml:      thresholds.fluid_ml_max      != null ? Math.round(thresholds.fluid_ml_max      * p)         : null,
  };
}

export function detectMealSlot(): MealSlot {
  const h = new Date().getUTCHours();
  if (h >= 5  && h < 10) return "breakfast";
  if (h >= 10 && h < 14) return "lunch";
  if (h >= 14 && h < 18) return "snack";
  if (h >= 18 && h < 22) return "dinner";
  return "snack";
}

export function futureMealSlots(current: MealSlot): MealSlot[] {
  const order: MealSlot[] = ["breakfast", "lunch", "snack", "dinner"];
  const idx = order.indexOf(current);
  return idx === -1 ? [] : order.slice(idx + 1);
}

export function computeDynamicFutureMealTargets(
  dailyRemaining: NutrientBudget,
  futureSlots: MealSlot[]
): Array<{ meal_slot: MealSlot; meal_slot_label: string; target: NutrientBudget }> {
  if (futureSlots.length === 0) return [];

  const totalProportion = futureSlots.reduce((s, slot) => s + MEAL_PROPORTIONS[slot], 0);
  if (totalProportion === 0) return [];

  return futureSlots.map((slot) => {
    const frac = MEAL_PROPORTIONS[slot] / totalProportion;
    return {
      meal_slot:       slot,
      meal_slot_label: MEAL_LABELS[slot],
      target: {
        calories:      dailyRemaining.calories      != null ? Math.max(0, Math.round(dailyRemaining.calories      * frac))         : null,
        protein_g:     dailyRemaining.protein_g     != null ? Math.max(0, Math.round(dailyRemaining.protein_g     * frac * 10) / 10) : null,
        potassium_mg:  dailyRemaining.potassium_mg  != null ? Math.max(0, Math.round(dailyRemaining.potassium_mg  * frac))         : null,
        sodium_mg:     dailyRemaining.sodium_mg     != null ? Math.max(0, Math.round(dailyRemaining.sodium_mg     * frac))         : null,
        phosphorus_mg: dailyRemaining.phosphorus_mg != null ? Math.max(0, Math.round(dailyRemaining.phosphorus_mg * frac))         : null,
        fluid_ml:      dailyRemaining.fluid_ml      != null ? Math.max(0, Math.round(dailyRemaining.fluid_ml      * frac))         : null,
      },
    };
  });
}

export function aggregateNutrients(
  foods: Array<{
    calories?: number | null;
    protein_g?: number | null;
    potassium_mg?: number | null;
    sodium_mg?: number | null;
    phosphorus_mg?: number | null;
    fluid_ml?: number | null;
  }>
): NutrientBudget {
  return foods.reduce<NutrientBudget>(
    (acc, f) => ({
      calories:      (acc.calories      ?? 0) + (f.calories      ?? 0),
      protein_g:     (acc.protein_g     ?? 0) + (f.protein_g     ?? 0),
      potassium_mg:  (acc.potassium_mg  ?? 0) + (f.potassium_mg  ?? 0),
      sodium_mg:     (acc.sodium_mg     ?? 0) + (f.sodium_mg     ?? 0),
      phosphorus_mg: (acc.phosphorus_mg ?? 0) + (f.phosphorus_mg ?? 0),
      fluid_ml:      (acc.fluid_ml      ?? 0) + (f.fluid_ml      ?? 0),
    }),
    { calories: 0, protein_g: 0, potassium_mg: 0, sodium_mg: 0, phosphorus_mg: 0, fluid_ml: 0 }
  );
}
