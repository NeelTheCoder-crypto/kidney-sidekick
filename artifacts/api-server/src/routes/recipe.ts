import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { mealsTable, recipeQaLogsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { answerRecipeQuestion } from "../lib/ai";
import { getUserAIContext } from "../lib/userContext";
import { makerCheckerRecipeQA } from "../lib/makerChecker";

const router: IRouter = Router();

const RecipeQASchema = z.object({
  meal_id: z.string().uuid().optional(),
  question_text: z.string().min(1).max(1000),
});

router.post("/recipe/qa", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const parse = RecipeQASchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const { meal_id, question_text } = parse.data;

  const [context, meal] = await Promise.all([
    getUserAIContext(user_id, false, false),
    meal_id
      ? db.select().from(mealsTable).where(eq(mealsTable.meal_id, meal_id)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
  ]);

  if (!context) {
    res.status(400).json({ error: "User profile not found" });
    return;
  }

  try {
    const mealContext = meal
      ? { meal_name: meal.meal_name, ingredients: meal.ingredients, recipe_steps: meal.recipe_steps }
      : undefined;

    const rawAnswer = await answerRecipeQuestion(question_text, context, mealContext);

    const checked = await makerCheckerRecipeQA(user_id, rawAnswer, question_text);

    await db.insert(recipeQaLogsTable).values({
      user_id,
      meal_id: meal_id ?? null,
      question_text,
      answer_text: checked.final_answer,
    });

    res.json({
      question: question_text,
      answer: checked.final_answer,
      meal_id: meal_id ?? null,
      meal_name: meal?.meal_name ?? null,
      review_needed: checked.review_needed,
      checker_warnings: checked.warnings,
    });
  } catch (err) {
    console.error("[recipe/qa] error:", err);
    res.status(500).json({ error: "Could not process your question. Please try again." });
  }
});

router.get("/recipe/qa/history", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const history = await db
    .select()
    .from(recipeQaLogsTable)
    .where(eq(recipeQaLogsTable.user_id, user_id));

  res.json({ history, count: history.length });
});

export default router;
