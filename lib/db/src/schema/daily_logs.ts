import { pgTable, uuid, date, real, timestamp, pgEnum, varchar } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const mealTypeEnum = pgEnum("meal_type", ["breakfast", "lunch", "dinner", "snack"]);

export const dailyLogsTable = pgTable("daily_logs", {
  log_id: uuid("log_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  log_date: date("log_date").notNull(),
  total_calories: real("total_calories"),
  total_protein_g: real("total_protein_g"),
  total_potassium_mg: real("total_potassium_mg"),
  total_sodium_mg: real("total_sodium_mg"),
  total_phosphorus_mg: real("total_phosphorus_mg"),
  total_fluid_ml: real("total_fluid_ml"),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const loggedFoodsTable = pgTable("logged_foods", {
  logged_food_id: uuid("logged_food_id").primaryKey().defaultRandom(),
  log_id: uuid("log_id").notNull().references(() => dailyLogsTable.log_id, { onDelete: "cascade" }),
  meal_type: mealTypeEnum("meal_type").notNull(),
  food_name: varchar("food_name", { length: 100 }).notNull(),
  serving_label: varchar("serving_label", { length: 200 }),
  servings: real("servings"),
  calories: real("calories"),
  protein_g: real("protein_g"),
  potassium_mg: real("potassium_mg"),
  sodium_mg: real("sodium_mg"),
  phosphorus_mg: real("phosphorus_mg"),
  fluid_ml: real("fluid_ml"),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const insertDailyLogSchema = createInsertSchema(dailyLogsTable).omit({
  log_id: true,
  created_at: true,
  updated_at: true,
});

export const insertLoggedFoodSchema = createInsertSchema(loggedFoodsTable).omit({
  logged_food_id: true,
  created_at: true,
  updated_at: true,
});

export type InsertDailyLog = z.infer<typeof insertDailyLogSchema>;
export type DailyLog = typeof dailyLogsTable.$inferSelect;
export type InsertLoggedFood = z.infer<typeof insertLoggedFoodSchema>;
export type LoggedFood = typeof loggedFoodsTable.$inferSelect;
