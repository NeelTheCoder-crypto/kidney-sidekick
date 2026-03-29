import { pgTable, uuid, varchar, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const foodExclusionsTable = pgTable("food_exclusions", {
  exclusion_id: uuid("exclusion_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  food_item: varchar("food_item", { length: 100 }).notNull(),
  reason: varchar("reason", { length: 255 }),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const insertFoodExclusionSchema = createInsertSchema(foodExclusionsTable).omit({
  exclusion_id: true,
  created_at: true,
  updated_at: true,
});

export type InsertFoodExclusion = z.infer<typeof insertFoodExclusionSchema>;
export type FoodExclusion = typeof foodExclusionsTable.$inferSelect;
