import { pgTable, uuid, timestamp, json, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const insightTypeEnum = pgEnum("insight_type", ["food_check", "meal_plan", "lab_analysis", "recipe_QA"]);
export const auditActionEnum = pgEnum("audit_action", ["displayed", "adjusted", "flagged"]);

export const aiInsightsTable = pgTable("ai_insights", {
  insight_id: uuid("insight_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  insight_type: insightTypeEnum("insight_type").notNull(),
  content: json("content").notNull(),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const auditLogsTable = pgTable("audit_logs", {
  audit_id: uuid("audit_id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => usersTable.user_id, { onDelete: "cascade" }),
  maker_output: json("maker_output").notNull(),
  checker_output: json("checker_output").notNull(),
  action_taken: auditActionEnum("action_taken").notNull(),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const insertAiInsightSchema = createInsertSchema(aiInsightsTable).omit({
  insight_id: true,
  created_at: true,
  updated_at: true,
});

export const insertAuditLogSchema = createInsertSchema(auditLogsTable).omit({
  audit_id: true,
  timestamp: true,
});

export type InsertAiInsight = z.infer<typeof insertAiInsightSchema>;
export type AiInsight = typeof aiInsightsTable.$inferSelect;
export type InsertAuditLog = z.infer<typeof insertAuditLogSchema>;
export type AuditLog = typeof auditLogsTable.$inferSelect;
