import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { shoppingListsTable, mealsTable, mealPreferenceLogsTable } from "@workspace/db";
import { eq, and, desc, gte, between } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

const ShoppingItemSchema = z.object({
  name: z.string().min(1),
  quantity: z.number().positive(),
  unit: z.string().min(1),
  category: z.enum(["Produce", "Proteins", "Grains", "Dairy", "Pantry", "Beverages", "Manual", "Other"]).default("Other"),
  checked: z.boolean().default(false),
});

const UpsertShoppingListSchema = z.object({
  list_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  items: z.array(ShoppingItemSchema),
});

const UpdateItemSchema = z.object({
  item_name: z.string(),
  checked: z.boolean(),
  list_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

type ShoppingItem = z.infer<typeof ShoppingItemSchema>;

function categorizeIngredient(name: string): string {
  const n = name.toLowerCase();
  if (/chicken|beef|fish|salmon|tuna|turkey|egg|pork|shrimp/.test(n)) return "Proteins";
  if (/rice|bread|pasta|flour|oat|cereal|tortilla|noodle/.test(n)) return "Grains";
  if (/milk|cheese|yogurt|butter|cream/.test(n)) return "Dairy";
  if (/apple|blueberr|strawberr|cabbage|cauliflower|lettuce|carrot|zucchini|cucumber|onion|garlic|pepper/.test(n)) return "Produce";
  if (/oil|salt|sugar|spice|herb|sauce|vinegar|soy/.test(n)) return "Pantry";
  if (/water|juice|tea|coffee/.test(n)) return "Beverages";
  return "Other";
}

function buildItemsFromIngredients(
  ingredients: Array<{ name: string; quantity: number; unit: string }>
): ShoppingItem[] {
  const itemMap = new Map<string, { quantity: number; unit: string; category: string }>();
  for (const ing of ingredients) {
    const key = ing.name.toLowerCase().trim();
    const existing = itemMap.get(key);
    if (existing && existing.unit === ing.unit) {
      existing.quantity += ing.quantity;
    } else {
      itemMap.set(key, {
        quantity: ing.quantity,
        unit: ing.unit,
        category: categorizeIngredient(ing.name),
      });
    }
  }
  return Array.from(itemMap.entries()).map(([name, data]) => ({
    name: name.charAt(0).toUpperCase() + name.slice(1),
    quantity: Math.round(data.quantity * 10) / 10,
    unit: data.unit,
    category: data.category as ShoppingItem["category"],
    checked: false,
  }));
}

router.get("/shopping/list", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const { date } = req.query;

  const targetDate = (typeof date === "string" && date) || new Date().toISOString().slice(0, 10);

  const [existing] = await db
    .select()
    .from(shoppingListsTable)
    .where(and(eq(shoppingListsTable.user_id, user_id), eq(shoppingListsTable.list_date, targetDate)))
    .limit(1);

  if (existing) {
    res.json({ shopping_list: existing });
    return;
  }

  const likedMealRows = await db
    .select({ meal: mealsTable })
    .from(mealPreferenceLogsTable)
    .innerJoin(mealsTable, eq(mealPreferenceLogsTable.meal_id, mealsTable.meal_id))
    .where(and(eq(mealPreferenceLogsTable.user_id, user_id), eq(mealPreferenceLogsTable.liked, true)))
    .orderBy(desc(mealPreferenceLogsTable.timestamp))
    .limit(28);

  let sourceMeals = likedMealRows.map((r) => r.meal);
  let sourceDescription = "planned meals (liked)";

  if (sourceMeals.length === 0) {
    const anyInteractedRows = await db
      .select({ meal: mealsTable })
      .from(mealPreferenceLogsTable)
      .innerJoin(mealsTable, eq(mealPreferenceLogsTable.meal_id, mealsTable.meal_id))
      .where(eq(mealPreferenceLogsTable.user_id, user_id))
      .orderBy(desc(mealPreferenceLogsTable.timestamp))
      .limit(14);

    if (anyInteractedRows.length > 0) {
      sourceMeals = anyInteractedRows.map((r) => r.meal);
      sourceDescription = "recently viewed meals";
    } else {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const recentRows = await db
        .select()
        .from(mealsTable)
        .where(gte(mealsTable.created_at, sevenDaysAgo))
        .orderBy(desc(mealsTable.created_at))
        .limit(7);

      if (recentRows.length > 0) {
        sourceMeals = recentRows;
        sourceDescription = "recently generated meals";
      }
    }
  }

  if (sourceMeals.length === 0) {
    res.json({
      shopping_list: null,
      message:
        "No planned meals found to generate a shopping list. Browse or like some meals first, or add items manually.",
    });
    return;
  }

  const allIngredients: Array<{ name: string; quantity: number; unit: string }> = [];
  for (const meal of sourceMeals) {
    const ingredients = meal.ingredients;
    if (ingredients) allIngredients.push(...ingredients);
  }

  const items = buildItemsFromIngredients(allIngredients);

  const [newList] = await db
    .insert(shoppingListsTable)
    .values({ user_id, list_date: targetDate, items })
    .returning();

  res.status(201).json({ shopping_list: newList, generated: true, source_meal_count: sourceMeals.length, source: sourceDescription });
});

router.post("/shopping/list", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;

  const parse = UpsertShoppingListSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const { list_date, items } = parse.data;
  const targetDate = list_date ?? new Date().toISOString().slice(0, 10);

  const [existing] = await db
    .select()
    .from(shoppingListsTable)
    .where(and(eq(shoppingListsTable.user_id, user_id), eq(shoppingListsTable.list_date, targetDate)))
    .limit(1);

  let result;
  if (existing) {
    const existingItems = (existing.items as ShoppingItem[]) ?? [];
    const mergedMap = new Map<string, ShoppingItem>();
    for (const item of existingItems) mergedMap.set(item.name.toLowerCase(), item);
    for (const item of items) mergedMap.set(item.name.toLowerCase(), { ...mergedMap.get(item.name.toLowerCase()), ...item });
    const merged = Array.from(mergedMap.values());

    [result] = await db
      .update(shoppingListsTable)
      .set({ items: merged, updated_at: new Date() })
      .where(eq(shoppingListsTable.shopping_list_id, existing.shopping_list_id))
      .returning();
  } else {
    [result] = await db
      .insert(shoppingListsTable)
      .values({ user_id, list_date: targetDate, items })
      .returning();
  }

  res.status(200).json({ message: "Shopping list saved", shopping_list: result });
});

function getWeekRange(anchorDate?: string): { weekStart: string; weekEnd: string } {
  const anchor = anchorDate ? new Date(anchorDate) : new Date();
  const dow = anchor.getUTCDay();
  const diffToMonday = (dow + 6) % 7;
  const monday = new Date(anchor);
  monday.setUTCDate(anchor.getUTCDate() - diffToMonday);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    weekStart: monday.toISOString().slice(0, 10),
    weekEnd: sunday.toISOString().slice(0, 10),
  };
}

router.post("/shopping/list/refresh", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const { date } = req.query;
  const anchorDate = (typeof date === "string" && date) || new Date().toISOString().slice(0, 10);

  const { weekStart, weekEnd } = getWeekRange(anchorDate);

  const listDate = weekStart;
  const [existing] = await db
    .select()
    .from(shoppingListsTable)
    .where(and(eq(shoppingListsTable.user_id, user_id), eq(shoppingListsTable.list_date, listDate)))
    .limit(1);

  const existingItems: ShoppingItem[] = (existing?.items as ShoppingItem[]) ?? [];
  const manualItems = existingItems.filter(
    (item) => item.category === "Manual" || (item as { manual?: boolean }).manual
  );

  const weekMeals = await db
    .select()
    .from(mealsTable)
    .where(and(
      eq(mealsTable.user_id, user_id),
      between(mealsTable.plan_date, weekStart, weekEnd)
    ));

  let sourceMeals = weekMeals;
  if (sourceMeals.length === 0) {
    const likedRows = await db
      .select({ meal: mealsTable })
      .from(mealPreferenceLogsTable)
      .innerJoin(mealsTable, eq(mealPreferenceLogsTable.meal_id, mealsTable.meal_id))
      .where(and(
        eq(mealPreferenceLogsTable.user_id, user_id),
        eq(mealPreferenceLogsTable.liked, true)
      ))
      .orderBy(desc(mealPreferenceLogsTable.timestamp))
      .limit(28);
    sourceMeals = likedRows.map((r) => r.meal);
  }

  const allIngredients: Array<{ name: string; quantity: number; unit: string }> = [];
  for (const meal of sourceMeals) {
    if (meal.ingredients) allIngredients.push(...meal.ingredients);
  }

  const planItems = buildItemsFromIngredients(allIngredients);
  const mergedMap = new Map<string, ShoppingItem>();
  for (const item of planItems) mergedMap.set(item.name.toLowerCase(), item);
  for (const item of manualItems) mergedMap.set(item.name.toLowerCase(), item);

  const items = Array.from(mergedMap.values());

  let result;
  if (existing) {
    [result] = await db
      .update(shoppingListsTable)
      .set({ items, updated_at: new Date() })
      .where(eq(shoppingListsTable.shopping_list_id, existing.shopping_list_id))
      .returning();
  } else {
    [result] = await db
      .insert(shoppingListsTable)
      .values({ user_id, list_date: listDate, items })
      .returning();
  }

  res.json({
    message: "Shopping list refreshed from current week plan",
    shopping_list: result,
    week_start: weekStart,
    week_end: weekEnd,
    source_meal_count: sourceMeals.length,
  });
});

router.patch("/shopping/list/item", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const parse = UpdateItemSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const { item_name, checked, list_date } = parse.data;
  const targetListDate = list_date ?? getWeekRange(new Date().toISOString().slice(0, 10)).weekStart;

  const [existing] = await db
    .select()
    .from(shoppingListsTable)
    .where(and(eq(shoppingListsTable.user_id, user_id), eq(shoppingListsTable.list_date, targetListDate)))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: "Shopping list not found" });
    return;
  }

  const items = (existing.items as ShoppingItem[]) ?? [];
  const updated = items.map((item) =>
    item.name.toLowerCase() === item_name.toLowerCase() ? { ...item, checked } : item
  );

  const [result] = await db
    .update(shoppingListsTable)
    .set({ items: updated, updated_at: new Date() })
    .where(eq(shoppingListsTable.shopping_list_id, existing.shopping_list_id))
    .returning();

  res.json({ message: "Item updated", shopping_list: result });
});

export default router;
