import { pgTable, uuid, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";
import { mealsTable } from "./meals";

export const recipeQaLogsTable = pgTable("recipe_qa_logs", {
  qa_id: uuid("qa_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  meal_id: uuid("meal_id").references(() => mealsTable.meal_id, { onDelete: "set null" }),
  question_text: text("question_text").notNull(),
  answer_text: text("answer_text").notNull(),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const insertRecipeQaLogSchema = createInsertSchema(recipeQaLogsTable).omit({
  qa_id: true,
  timestamp: true,
});

export type InsertRecipeQaLog = z.infer<typeof insertRecipeQaLogSchema>;
export type RecipeQaLog = typeof recipeQaLogsTable.$inferSelect;
