import { pgTable, uuid, date, timestamp, json } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const shoppingListsTable = pgTable("shopping_lists", {
  shopping_list_id: uuid("shopping_list_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  list_date: date("list_date").notNull(),
  items: json("items").$type<Array<{ name: string; quantity?: number; unit?: string; category: string; checked: boolean; source?: "manual" | "meal" }>>(),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const insertShoppingListSchema = createInsertSchema(shoppingListsTable).omit({
  shopping_list_id: true,
  created_at: true,
  updated_at: true,
});

export type InsertShoppingList = z.infer<typeof insertShoppingListSchema>;
export type ShoppingList = typeof shoppingListsTable.$inferSelect;
