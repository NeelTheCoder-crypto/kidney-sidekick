import { pgTable, uuid, varchar, timestamp, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const severityEnum = pgEnum("severity", ["mild", "moderate", "severe"]);

export const comorbiditiesTable = pgTable("comorbidities", {
  comorbidity_id: uuid("comorbidity_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  comorbidity_name: varchar("comorbidity_name", { length: 50 }).notNull(),
  severity: severityEnum("severity"),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const insertComorbiditySchema = createInsertSchema(comorbiditiesTable).omit({
  comorbidity_id: true,
  created_at: true,
  updated_at: true,
});

export type InsertComorbidity = z.infer<typeof insertComorbiditySchema>;
export type Comorbidity = typeof comorbiditiesTable.$inferSelect;
