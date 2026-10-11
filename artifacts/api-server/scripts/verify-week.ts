import assert from "node:assert/strict";
import { db, pool, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { estimateWeeklyGroceries, weeklyStaplesAreReused } from "../src/lib/groceryBudget";

// Real smoke check through the same proxy used by the app, never a real user.
const domain = process.env.REPLIT_DEV_DOMAIN;
assert(domain, "Development domain is required");
const base = `https://${domain}/api`;
let userId: string | undefined;
let token: string | undefined;
async function request(path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(130_000),
  });
  const text = await response.text();
  let result;
  try { result = JSON.parse(text); } catch { throw Error(`Non-JSON gateway response: HTTP ${response.status}`); }
  if (!response.ok) throw Error(`HTTP ${response.status}: ${result.error}`);
  return result;
}
try {
  const registration = await request("/auth/register", {
    username: "Weekly meal smoke check", email: `week-smoke-${Date.now()}@example.invalid`,
    password: "test-password-123", date_of_birth: "1970-01-15", gender: "male",
    height_cm: 175, weight_kg: 75, ckd_stage: 3, dialysis_type: "none",
  });
  userId = registration.user.user_id;
  token = registration.token;
  await request("/preferences", { top_cuisines: [{ cuisine_name: "American", priority_rank: 1 }] });
  const started = Date.now();
  const week = await request("/meals/generate-week", { week_start: "2026-10-11" });
  assert.equal(week.meals.length, 28);
  assert.equal(week.complete, true);
  assert.equal(new Set(week.meals.map((meal: any) => `${meal.plan_date}:${meal.meal_type}`)).size, 28);
  const groceries = estimateWeeklyGroceries(week.meals);
  assert(groceries.withinBudget);
  assert(weeklyStaplesAreReused(week.meals));
  const saved = await request("/meals/week?week_start=2026-10-11");
  assert.equal(saved.meals.length, 28);
  console.log(JSON.stringify({ count: week.meals.length, estimatedGroceries: groceries.total, seconds: Math.round((Date.now() - started) / 1000) }));
} finally {
  if (userId) await db.delete(usersTable).where(eq(usersTable.user_id, userId));
  await pool.end();
}
