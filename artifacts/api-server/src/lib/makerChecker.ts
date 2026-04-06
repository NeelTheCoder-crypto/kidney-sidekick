import { db } from "@workspace/db";
import { auditLogsTable } from "@workspace/db";

type SafetyRating = "Green" | "Yellow" | "Red";

interface NutrientAmounts {
  protein_g?: number | null;
  potassium_mg?: number | null;
  sodium_mg?: number | null;
  phosphorus_mg?: number | null;
}

interface Thresholds {
  protein_g_max?: number | null;
  potassium_mg_max?: number | null;
  sodium_mg_max?: number | null;
  phosphorus_mg_max?: number | null;
}

interface TodayTotals {
  total_protein_g?: number | null;
  total_potassium_mg?: number | null;
  total_sodium_mg?: number | null;
  total_phosphorus_mg?: number | null;
}

export interface CheckerResult {
  rating: SafetyRating;
  warnings: string[];
  action: "displayed" | "adjusted" | "flagged";
  review_needed: boolean;
}

export async function makerCheckerFoodCheck(
  userId: string,
  makerRating: SafetyRating,
  makerNutrients: NutrientAmounts,
  thresholds: Thresholds,
  todayTotals: TodayTotals,
  exclusionHit: boolean
): Promise<CheckerResult> {
  const warnings: string[] = [];
  let finalRating: SafetyRating = makerRating;

  const check = (
    nutrientLabel: string,
    itemAmount: number | null | undefined,
    todayAmount: number | null | undefined,
    max: number | null | undefined
  ) => {
    if (!max || !itemAmount) return;
    const projected = (todayAmount ?? 0) + itemAmount;
    const pct = projected / max;
    if (pct > 1.0) {
      warnings.push(`Adding this food will exceed your daily ${nutrientLabel} limit (${Math.round(pct * 100)}% of limit)`);
      finalRating = "Red";
    } else if (pct > 0.8) {
      warnings.push(`This will bring your daily ${nutrientLabel} to ${Math.round(pct * 100)}% of your limit`);
      if (finalRating === "Green") finalRating = "Yellow";
    }
  };

  if (!exclusionHit) {
    check("potassium", makerNutrients.potassium_mg, todayTotals.total_potassium_mg, thresholds.potassium_mg_max);
    check("sodium", makerNutrients.sodium_mg, todayTotals.total_sodium_mg, thresholds.sodium_mg_max);
    check("protein", makerNutrients.protein_g, todayTotals.total_protein_g, thresholds.protein_g_max);
    check("phosphorus", makerNutrients.phosphorus_mg, todayTotals.total_phosphorus_mg, thresholds.phosphorus_mg_max);
  }

  const action: "displayed" | "adjusted" | "flagged" =
    finalRating !== makerRating ? "adjusted" : "displayed";

  const checkerOutput = { rating: finalRating, warnings, action };

  db.insert(auditLogsTable)
    .values({
      user_id: userId,
      maker_output: { rating: makerRating, nutrients: makerNutrients } as unknown as Record<string, unknown>,
      checker_output: checkerOutput as unknown as Record<string, unknown>,
      action_taken: action,
    })
    .catch(() => {});

  return {
    rating: finalRating,
    warnings,
    action,
    review_needed: false,
  };
}

export async function makerCheckerMeal(
  userId: string,
  makerMeal: Record<string, unknown>,
  thresholds: Thresholds
): Promise<{ meal: Record<string, unknown>; action: "displayed" | "adjusted" | "flagged"; warnings: string[] }> {
  const warnings: string[] = [];
  let action: "displayed" | "adjusted" | "flagged" = "displayed";

  const potassium = makerMeal["potassium_mg"] as number | undefined;
  const sodium = makerMeal["sodium_mg"] as number | undefined;
  const protein = makerMeal["protein_g"] as number | undefined;
  const phosphorus = makerMeal["phosphorus_mg"] as number | undefined;

  if (thresholds.potassium_mg_max && potassium && potassium > thresholds.potassium_mg_max * 0.4) {
    warnings.push(`This meal contains ${potassium}mg potassium — more than 40% of your daily limit in one meal`);
    action = "flagged";
  }
  if (thresholds.sodium_mg_max && sodium && sodium > thresholds.sodium_mg_max * 0.5) {
    warnings.push(`This meal contains ${sodium}mg sodium — more than 50% of your daily limit in one meal`);
    action = action === "flagged" ? "flagged" : "adjusted";
  }
  if (thresholds.phosphorus_mg_max && phosphorus && phosphorus > thresholds.phosphorus_mg_max * 0.4) {
    warnings.push(`This meal contains ${phosphorus}mg phosphorus — more than 40% of your daily limit in one meal`);
    action = action === "flagged" ? "flagged" : "adjusted";
  }
  if (thresholds.protein_g_max && protein && protein > thresholds.protein_g_max * 0.4) {
    warnings.push(`This meal contains ${protein}g protein — more than 40% of your daily limit in one meal`);
    action = action === "flagged" ? "flagged" : "adjusted";
  }

  const checkedMeal = action === "flagged"
    ? { ...makerMeal, checker_warnings: warnings, review_needed: true }
    : { ...makerMeal, checker_warnings: warnings };

  db.insert(auditLogsTable)
    .values({
      user_id: userId,
      maker_output: makerMeal as unknown as Record<string, unknown>,
      checker_output: checkedMeal as unknown as Record<string, unknown>,
      action_taken: action,
    })
    .catch(() => {});

  return { meal: checkedMeal, action, warnings };
}
