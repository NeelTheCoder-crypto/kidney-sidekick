import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { aiInsightsTable } from "@workspace/db";
import { eq, and, desc } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { generateInsights } from "../lib/ai";
import { getUserAIContext, getRecentDailyLogs } from "../lib/userContext";
import { makerCheckerInsights } from "../lib/makerChecker";

const router: IRouter = Router();

function hashLogs(
  logs: Array<{
    log_date: string;
    total_potassium_mg?: number | null;
    total_sodium_mg?: number | null;
    total_protein_g?: number | null;
    total_phosphorus_mg?: number | null;
  }>
): string {
  const key = logs
    .map(
      (l) =>
        `${l.log_date}:${l.total_potassium_mg ?? 0}:${l.total_sodium_mg ?? 0}:${l.total_protein_g ?? 0}:${l.total_phosphorus_mg ?? 0}`
    )
    .join("|");
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(31, h) + key.charCodeAt(i);
    h |= 0;
  }
  return String(h >>> 0);
}

router.get("/ai/insights", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const [context, logs] = await Promise.all([
    getUserAIContext(user_id, false, false),
    getRecentDailyLogs(user_id, 7),
  ]);

  if (!context) {
    res.status(400).json({ error: "User profile not found" });
    return;
  }

  const dataHash = hashLogs(logs);

  const [cached] = await db
    .select()
    .from(aiInsightsTable)
    .where(and(eq(aiInsightsTable.user_id, user_id), eq(aiInsightsTable.insight_type, "meal_plan")))
    .orderBy(desc(aiInsightsTable.created_at))
    .limit(1);

  const cachedContent = cached?.content as { observations?: string[]; data_hash?: string } | undefined;
  if (cachedContent?.data_hash === dataHash && cachedContent?.observations?.length) {
    res.json({
      observations: cachedContent.observations,
      cached: true,
      generated_at: cached!.created_at,
    });
    return;
  }

  try {
    const rawObservations = await generateInsights(context, logs);
    const checked = await makerCheckerInsights(user_id, rawObservations);

    const [insight] = await db
      .insert(aiInsightsTable)
      .values({
        user_id,
        insight_type: "meal_plan",
        content: { observations: checked.observations, data_hash: dataHash },
      })
      .returning();

    res.json({
      observations: checked.observations,
      checker_warnings: checked.warnings,
      cached: false,
      generated_at: insight.created_at,
    });
  } catch {
    res.status(500).json({ error: "Could not generate insights. Please try again." });
  }
});

export default router;
