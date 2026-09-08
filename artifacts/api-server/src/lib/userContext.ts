import { db } from "@workspace/db";
import {
  usersTable,
  nutrientThresholdsTable,
  comorbiditiesTable,
  preferencesTable,
  foodExclusionsTable,
  dailyLogsTable,
  mealPreferenceLogsTable,
  mealsTable,
} from "@workspace/db";
import { eq, and, gte, desc } from "drizzle-orm";
import type { UserAIContext } from "./ai";

export async function getUserAIContext(
  userId: string,
  includeTodayTotals = false,
  includeLikedMeals = false
): Promise<UserAIContext | null> {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.user_id, userId))
    .limit(1);

  if (!user) return null;

  const [thresholds, comorbidities, prefs, exclusions] = await Promise.all([
    db.select().from(nutrientThresholdsTable).where(eq(nutrientThresholdsTable.user_id, userId)).limit(1),
    db.select({ name: comorbiditiesTable.comorbidity_name }).from(comorbiditiesTable).where(eq(comorbiditiesTable.user_id, userId)),
    db.select().from(preferencesTable).where(eq(preferencesTable.user_id, userId)).limit(1),
    db.select({ food_item: foodExclusionsTable.food_item }).from(foodExclusionsTable).where(eq(foodExclusionsTable.user_id, userId)),
  ]);

  const context: UserAIContext = {
    ckd_stage: user.ckd_stage,
    weight_kg: user.weight_kg,
    dialysis_type: user.dialysis_type,
    comorbidities: comorbidities.map((c) => c.name),
    thresholds: thresholds[0] ?? {},
    top_cuisines: (prefs[0]?.top_cuisines as Array<{ cuisine_name: string; priority_rank: number }> | null)
      ?.sort((a, b) => a.priority_rank - b.priority_rank)
      .map((c) => c.cuisine_name) ?? [],
    diet_type: prefs[0]?.diet_type ?? "normal",
    dietary_restrictions: exclusions.map((row) => row.food_item),
  };

  if (includeTodayTotals) {
    const today = new Date().toISOString().slice(0, 10);
    const [todayLog] = await db
      .select()
      .from(dailyLogsTable)
      .where(and(eq(dailyLogsTable.user_id, userId), eq(dailyLogsTable.log_date, today)))
      .limit(1);
    context.today_totals = todayLog ?? {};
  }

  if (includeLikedMeals) {
    const [liked, disliked] = await Promise.all([
      db
        .select({ meal_name: mealsTable.meal_name })
        .from(mealPreferenceLogsTable)
        .innerJoin(mealsTable, eq(mealPreferenceLogsTable.meal_id, mealsTable.meal_id))
        .where(and(eq(mealPreferenceLogsTable.user_id, userId), eq(mealPreferenceLogsTable.liked, true)))
        .orderBy(desc(mealPreferenceLogsTable.timestamp))
        .limit(10),
      db
        .select({ meal_name: mealsTable.meal_name })
        .from(mealPreferenceLogsTable)
        .innerJoin(mealsTable, eq(mealPreferenceLogsTable.meal_id, mealsTable.meal_id))
        .where(and(eq(mealPreferenceLogsTable.user_id, userId), eq(mealPreferenceLogsTable.liked, false)))
        .orderBy(desc(mealPreferenceLogsTable.timestamp))
        .limit(10),
    ]);
    context.liked_meal_names = liked.map((r) => r.meal_name);
    context.disliked_meal_names = disliked.map((r) => r.meal_name);
  }

  return context;
}

export async function getRecentDailyLogs(userId: string, days = 7) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  return db
    .select()
    .from(dailyLogsTable)
    .where(and(eq(dailyLogsTable.user_id, userId), gte(dailyLogsTable.log_date, cutoffStr)))
    .orderBy(desc(dailyLogsTable.log_date));
}
