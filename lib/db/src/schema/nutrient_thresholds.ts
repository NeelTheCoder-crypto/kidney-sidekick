import { pgTable, uuid, real, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const nutrientThresholdsTable = pgTable("nutrient_thresholds", {
  threshold_id: uuid("threshold_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }).unique(),
  protein_g_max: real("protein_g_max"),
  potassium_mg_max: real("potassium_mg_max"),
  sodium_mg_max: real("sodium_mg_max").default(2300),
  phosphorus_mg_max: real("phosphorus_mg_max"),
  fluid_ml_max: real("fluid_ml_max"),
  calories_max: real("calories_max"),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const insertNutrientThresholdSchema = createInsertSchema(nutrientThresholdsTable).omit({
  threshold_id: true,
  created_at: true,
  updated_at: true,
});

export type InsertNutrientThreshold = z.infer<typeof insertNutrientThresholdSchema>;
export type NutrientThreshold = typeof nutrientThresholdsTable.$inferSelect;
