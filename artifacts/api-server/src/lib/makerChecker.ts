import { db } from "@workspace/db";
import { auditLogsTable, foodExclusionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { InsertAuditLog } from "@workspace/db";
import type { MealAIResult } from "./ai";

type SafetyRating = "Green" | "Yellow" | "Red";
type AuditAction = "displayed" | "adjusted" | "flagged";

interface NutrientAmounts {
  calories?: number | null;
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
  action: AuditAction;
  review_needed: boolean;
}

export function assessPortionShare(
  nutrients: NutrientAmounts,
  thresholds: Thresholds,
  mealType?: "breakfast" | "lunch" | "dinner" | "snack"
): { rating: SafetyRating; warnings: string[] } {
  let rating: SafetyRating = "Green";
  const warnings: string[] = [];
  // A small-calorie food is unlikely to be a full meal even when no meal slot was selected.
  const snackSized = mealType === "snack" || (!mealType && nutrients.calories != null && nutrients.calories <= 200);
  const limits = [
    ["potassium", nutrients.potassium_mg, thresholds.potassium_mg_max],
    ["sodium", nutrients.sodium_mg, thresholds.sodium_mg_max],
    ["phosphorus", nutrients.phosphorus_mg, thresholds.phosphorus_mg_max],
    ["protein", nutrients.protein_g, thresholds.protein_g_max],
  ] as const;
  for (const [label, amount, max] of limits) {
    if (amount == null || !Number.isFinite(amount) || max == null || max <= 0) continue;
    const share = amount / max;
    if (share >= 0.5) {
      rating = "Red";
      warnings.push(`This portion alone uses ${Math.round(share * 100)}% of your daily ${label} limit${snackSized ? " for a snack-sized food" : ""}. Consider a smaller portion with your care team's guidance.`);
    } else if (share >= 0.35) {
      if (rating === "Green") rating = "Yellow";
      warnings.push(`This portion alone uses ${Math.round(share * 100)}% of your daily ${label} limit.`);
    }
  }
  return { rating, warnings };
}

function writeAuditLog(row: InsertAuditLog): void {
  db.insert(auditLogsTable).values(row).catch(() => {});
}

async function getUserExclusions(userId: string): Promise<string[]> {
  const rows = await db
    .select({ food_item: foodExclusionsTable.food_item })
    .from(foodExclusionsTable)
    .where(eq(foodExclusionsTable.user_id, userId));
  return rows.map((r) => r.food_item.toLowerCase());
}

export async function makerCheckerFoodCheck(
  userId: string,
  makerRating: SafetyRating,
  makerNutrients: NutrientAmounts,
  thresholds: Thresholds,
  todayTotals: TodayTotals,
  exclusionHit: boolean,
  mealType?: "breakfast" | "lunch" | "dinner" | "snack"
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
    const portion = assessPortionShare(makerNutrients, thresholds, mealType);
    warnings.push(...portion.warnings);
    if (portion.rating === "Red") finalRating = "Red";
    else if (portion.rating === "Yellow" && finalRating === "Green") finalRating = "Yellow";
    check("potassium", makerNutrients.potassium_mg, todayTotals.total_potassium_mg, thresholds.potassium_mg_max);
    check("sodium", makerNutrients.sodium_mg, todayTotals.total_sodium_mg, thresholds.sodium_mg_max);
    check("protein", makerNutrients.protein_g, todayTotals.total_protein_g, thresholds.protein_g_max);
    check("phosphorus", makerNutrients.phosphorus_mg, todayTotals.total_phosphorus_mg, thresholds.phosphorus_mg_max);
  }

  const action: AuditAction = finalRating !== makerRating ? "adjusted" : "displayed";

  writeAuditLog({
    user_id: userId,
    maker_output: { rating: makerRating, nutrients: makerNutrients },
    checker_output: { rating: finalRating, warnings, action },
    action_taken: action,
  });

  return { rating: finalRating, warnings, action, review_needed: false };
}

export async function makerCheckerMeal(
  userId: string,
  makerMeal: MealAIResult,
  thresholds: Thresholds
): Promise<{ meal: MealAIResult & { checker_warnings: string[]; review_needed?: boolean }; action: AuditAction; warnings: string[] }> {
  const warnings: string[] = [];
  let action: AuditAction = "displayed";

  const { potassium_mg: potassium, sodium_mg: sodium, protein_g: protein, phosphorus_mg: phosphorus } = makerMeal;

  if (thresholds.potassium_mg_max && potassium && potassium > thresholds.potassium_mg_max * 0.4) {
    warnings.push(`This meal contains ${potassium}mg potassium — more than 40% of your daily limit in one meal`);
    action = "flagged";
  }
  if (thresholds.sodium_mg_max && sodium && sodium > thresholds.sodium_mg_max * 0.5) {
    warnings.push(`This meal contains ${sodium}mg sodium — more than 50% of your daily limit in one meal`);
    if (action !== "flagged") action = "adjusted";
  }
  if (thresholds.phosphorus_mg_max && phosphorus && phosphorus > thresholds.phosphorus_mg_max * 0.4) {
    warnings.push(`This meal contains ${phosphorus}mg phosphorus — more than 40% of your daily limit in one meal`);
    if (action !== "flagged") action = "adjusted";
  }
  if (thresholds.protein_g_max && protein && protein > thresholds.protein_g_max * 0.4) {
    warnings.push(`This meal contains ${protein}g protein — more than 40% of your daily limit in one meal`);
    if (action !== "flagged") action = "adjusted";
  }

  const checkedMeal = {
    ...makerMeal,
    checker_warnings: warnings,
    ...(action === "flagged" ? { review_needed: true } : {}),
  };

  writeAuditLog({
    user_id: userId,
    maker_output: makerMeal,
    checker_output: checkedMeal,
    action_taken: action,
  });

  return { meal: checkedMeal, action, warnings };
}

export interface RecipeQACheckerResult {
  final_answer: string;
  action: AuditAction;
  warnings: string[];
  review_needed: boolean;
}

export async function makerCheckerRecipeQA(
  userId: string,
  rawAnswer: string,
  question: string
): Promise<RecipeQACheckerResult> {
  const exclusions = await getUserExclusions(userId);
  const warnings: string[] = [];
  let action: AuditAction = "displayed";

  for (const exclusion of exclusions) {
    if (rawAnswer.toLowerCase().includes(exclusion)) {
      warnings.push(`This answer mentions "${exclusion}", which is on your exclusion list. Please consult your dietitian before consuming it.`);
      action = "flagged";
    }
  }

  const reviewNeeded = action === "flagged";
  const finalAnswer = reviewNeeded
    ? `${rawAnswer}\n\n⚠️ Dietary Review Note: ${warnings.join(" ")}`
    : rawAnswer;

  writeAuditLog({
    user_id: userId,
    maker_output: { type: "recipe_qa", question, raw_answer: rawAnswer },
    checker_output: { type: "recipe_qa", final_answer: finalAnswer, warnings, action },
    action_taken: action,
  });

  return { final_answer: finalAnswer, action, warnings, review_needed: reviewNeeded };
}

export interface InsightsCheckerResult {
  observations: string[];
  action: AuditAction;
  warnings: string[];
}

export async function makerCheckerInsights(
  userId: string,
  rawObservations: string[]
): Promise<InsightsCheckerResult> {
  const exclusions = await getUserExclusions(userId);
  const warnings: string[] = [];
  let action: AuditAction = "displayed";

  const checkedObservations = rawObservations.map((obs) => {
    const flagged = exclusions.filter((excl) => obs.toLowerCase().includes(excl));
    if (flagged.length > 0) {
      warnings.push(`An insight mentions "${flagged[0]}" which is on your exclusion list.`);
      action = action === "displayed" ? "adjusted" : action;
      return `${obs} (Note: this references a restricted food — consult your dietitian.)`;
    }
    return obs;
  });

  if (rawObservations.length === 0) {
    action = "flagged";
    warnings.push("No observations were generated.");
  }

  writeAuditLog({
    user_id: userId,
    maker_output: { type: "insights", observations: rawObservations },
    checker_output: { type: "insights", observations: checkedObservations, warnings, action },
    action_taken: action,
  });

  return { observations: checkedObservations, action, warnings };
}
