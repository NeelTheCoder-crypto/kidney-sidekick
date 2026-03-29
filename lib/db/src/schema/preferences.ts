import { pgTable, uuid, integer, timestamp, pgEnum, json } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const dietTypeEnum = pgEnum("diet_type", ["high", "normal", "low"]);

export const preferencesTable = pgTable("preferences", {
  preference_id: uuid("preference_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }).unique(),
  diet_type: dietTypeEnum("diet_type").notNull().default("normal"),
  fluid_limit_ml: integer("fluid_limit_ml"),
  top_cuisines: json("top_cuisines").$type<Array<{ cuisine_name: string; priority_rank: number }>>(),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const insertPreferenceSchema = createInsertSchema(preferencesTable).omit({
  preference_id: true,
  created_at: true,
  updated_at: true,
});

export type InsertPreference = z.infer<typeof insertPreferenceSchema>;
export type Preference = typeof preferencesTable.$inferSelect;
