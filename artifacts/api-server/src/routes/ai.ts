import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { aiInsightsTable } from "@workspace/db";
import { eq, and, gte, desc } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { generateInsights } from "../lib/ai";
import { getUserAIContext, getRecentDailyLogs } from "../lib/userContext";

const router: IRouter = Router();

const INSIGHT_CACHE_HOURS = 4;

router.get("/ai/insights", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const cacheAfter = new Date(Date.now() - INSIGHT_CACHE_HOURS * 60 * 60 * 1000);
  const [cached] = await db
    .select()
    .from(aiInsightsTable)
    .where(
      and(
        eq(aiInsightsTable.user_id, user_id),
        eq(aiInsightsTable.insight_type, "meal_plan"),
        gte(aiInsightsTable.created_at, cacheAfter)
      )
    )
    .orderBy(desc(aiInsightsTable.created_at))
    .limit(1);

  if (cached) {
    res.json({
      observations: (cached.content as { observations?: string[] }).observations ?? [],
      cached: true,
      generated_at: cached.created_at,
    });
    return;
  }

  const [context, logs] = await Promise.all([
    getUserAIContext(user_id, false, false),
    getRecentDailyLogs(user_id, 7),
  ]);

  if (!context) {
    res.status(400).json({ error: "User profile not found" });
    return;
  }

  try {
    const observations = await generateInsights(context, logs);

    const [insight] = await db
      .insert(aiInsightsTable)
      .values({
        user_id,
        insight_type: "meal_plan",
        content: { observations } as unknown as Record<string, unknown>,
      })
      .returning();

    res.json({
      observations,
      cached: false,
      generated_at: insight.created_at,
    });
  } catch {
    res.status(500).json({ error: "Could not generate insights. Please try again." });
  }
});

export default router;
