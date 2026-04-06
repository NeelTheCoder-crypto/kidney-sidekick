import { pgTable, uuid, varchar, real, timestamp, json, boolean, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { mealTypeEnum } from "./daily_logs";
import { usersTable } from "./users";

export const mealsTable = pgTable("meals", {
  meal_id: uuid("meal_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").references(() => usersTable.user_id, { onDelete: "cascade" }),
  plan_date: date("plan_date"),
  meal_name: varchar("meal_name", { length: 100 }).notNull(),
  meal_type: mealTypeEnum("meal_type").notNull(),
  cuisine_type: varchar("cuisine_type", { length: 50 }),
  calories: real("calories"),
  protein_g: real("protein_g"),
  potassium_mg: real("potassium_mg"),
  sodium_mg: real("sodium_mg"),
  phosphorus_mg: real("phosphorus_mg"),
  fluid_ml: real("fluid_ml"),
  ingredients: json("ingredients").$type<Array<{ name: string; quantity: number; unit: string }>>(),
  recipe_steps: json("recipe_steps").$type<string[]>(),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const mealPreferenceLogsTable = pgTable("meal_preference_logs", {
  preference_log_id: uuid("preference_log_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  meal_id: uuid("meal_id").notNull().references(() => mealsTable.meal_id, { onDelete: "cascade" }),
  liked: boolean("liked").notNull(),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const insertMealSchema = createInsertSchema(mealsTable).omit({
  meal_id: true,
  created_at: true,
  updated_at: true,
});

export const insertMealPreferenceLogSchema = createInsertSchema(mealPreferenceLogsTable).omit({
  preference_log_id: true,
  timestamp: true,
});

export type InsertMeal = z.infer<typeof insertMealSchema>;
export type Meal = typeof mealsTable.$inferSelect;
export type InsertMealPreferenceLog = z.infer<typeof insertMealPreferenceLogSchema>;
export type MealPreferenceLog = typeof mealPreferenceLogsTable.$inferSelect;
