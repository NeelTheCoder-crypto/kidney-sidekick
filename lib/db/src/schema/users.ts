import { pgTable, uuid, varchar, date, real, integer, timestamp, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const genderEnum = pgEnum("gender", ["male", "female", "other"]);
export const dialysisTypeEnum = pgEnum("dialysis_type", ["hemodialysis", "peritoneal", "home", "none"]);

export const usersTable = pgTable("users", {
  user_id: uuid("user_id").primaryKey().defaultRandom(),
  username: varchar("username", { length: 50 }).notNull(),
  email: varchar("email", { length: 100 }).notNull().unique(),
  password_hash: varchar("password_hash", { length: 256 }).notNull(),
  // Sign-up now asks for age instead; older accounts keep their date of birth and height.
  date_of_birth: date("date_of_birth"),
  birth_year: integer("birth_year"),
  gender: genderEnum("gender").notNull(),
  height_cm: real("height_cm"),
  weight_kg: real("weight_kg").notNull(),
  ckd_stage: real("ckd_stage").notNull(),
  dialysis_type: dialysisTypeEnum("dialysis_type"),
  created_at: timestamp("created_at").notNull().defaultNow(),
  updated_at: timestamp("updated_at").notNull().defaultNow(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({
  user_id: true,
  created_at: true,
  updated_at: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
