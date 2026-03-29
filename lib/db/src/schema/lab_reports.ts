import { pgTable, uuid, varchar, date, real, text, timestamp, json } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const labReportsTable = pgTable("lab_reports", {
  lab_report_id: uuid("lab_report_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  upload_date: timestamp("upload_date").notNull().defaultNow(),
  lab_date: date("lab_date").notNull(),
  lab_type: varchar("lab_type", { length: 50 }).notNull(),
  value: real("value").notNull(),
  unit: varchar("unit", { length: 20 }),
  reference_range: varchar("reference_range", { length: 50 }),
  trend_analysis: json("trend_analysis").$type<{ previous_values: number[]; trend: string; alert_level: string }>(),
  ocr_text: text("ocr_text"),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const insertLabReportSchema = createInsertSchema(labReportsTable).omit({
  lab_report_id: true,
  upload_date: true,
  created_at: true,
  updated_at: true,
});

export type InsertLabReport = z.infer<typeof insertLabReportSchema>;
export type LabReport = typeof labReportsTable.$inferSelect;
