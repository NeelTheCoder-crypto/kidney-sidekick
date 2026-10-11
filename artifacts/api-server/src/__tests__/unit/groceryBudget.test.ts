import { describe, it, expect } from "vitest";
import { estimateWeeklyGroceries, weeklyStaplesAreReused, reserveWeeklyGroceries, fitsReservedGroceries, remainingGroceries, weeklyIngredientLimits } from "../../lib/groceryBudget.js";
const meal = (name: string, quantity: number, unit = "g") => ({ ingredients: [{ name, quantity, unit }] });
describe("whole-package weekly groceries", () => {
  it("allocates all 28 servings without overusing any purchased package", () => {
    const reservation = reserveWeeklyGroceries(() => true);
    const slots = ["breakfast", "lunch", "dinner", "snack"] as const;
    const servings = Array.from({ length: 7 }, () => slots.map((slot) => ({
      ingredients: weeklyIngredientLimits(reservation, slot).map((limit) => ({ name: limit.name, quantity: limit.maxGrams, unit: "g" })),
    }))).flat();
    expect(fitsReservedGroceries(servings, reservation)).toBe(true);
    expect(estimateWeeklyGroceries(servings).unpriced).toEqual([]);
    expect(estimateWeeklyGroceries(servings).total).toBeLessThanOrEqual(65);
    expect(weeklyIngredientLimits(reservation, "breakfast").some((item) => item.name === "rolled oats")).toBe(true);
  });
  it("reserves the whole basket before choosing any recipes", () => {
    const plan = reserveWeeklyGroceries(() => true);
    expect(plan.total).toBeLessThanOrEqual(65);
    expect(plan.purchases.find((item) => item.name === "white rice")?.packages).toBe(2);
    expect(plan.purchases.some((item) => item.name === "vegetable oil")).toBe(true);
    expect(fitsReservedGroceries([meal("dry white rice", 1814)], plan)).toBe(true);
    expect(fitsReservedGroceries([meal("dry white rice", 1815)], plan)).toBe(false);
    expect(fitsReservedGroceries([meal("cheese", 1)], plan)).toBe(false);
    expect(remainingGroceries([meal("dry white rice", 100)], plan).find((item) => item.name === "white rice")?.grams_remaining).toBe(1714);
  });
  it("filters exclusions before reserving packages", () => {
    const plan = reserveWeeklyGroceries((name) => name !== "chicken");
    expect(plan.purchases.some((item) => item.name === "chicken")).toBe(false);
    expect(plan.purchases.some((item) => item.name === "dry lentils")).toBe(true);
    expect(plan.total).toBeLessThanOrEqual(65);
    const withoutRice = reserveWeeklyGroceries((name) => name !== "white rice");
    expect(withoutRice.total).toBeLessThanOrEqual(65);
    expect(withoutRice.purchases.some((item) => item.name === "white rice")).toBe(false);
    expect(withoutRice.purchases.some((item) => item.name === "potatoes")).toBe(true);
  });
  it("charges a full bag even for one small portion, shares the same bag between meals", () => {
    expect(estimateWeeklyGroceries([meal("dry white rice", 50)]).total).toBe(3);
    const basket = estimateWeeklyGroceries(Array.from({ length: 7 }, () => meal("cooked white rice", 158)));
    expect(basket.purchases).toEqual([{ name: "white rice", packages: 1, cost: 3 }]);
  });
  it("charges additional packages when the week exceeds the first bag", () => {
    expect(estimateWeeklyGroceries([meal("dry white rice", 908)]).total).toBe(6);
  });
  it("converts cooked cups correctly and does not mistake uncooked for cooked", () => {
    const cooked = estimateWeeklyGroceries([meal("cooked white rice", 10, "cups")]);
    const uncooked = estimateWeeklyGroceries([meal("uncooked white rice", 10, "cups")]);
    expect(cooked.purchases[0]?.packages).toBe(1);
    expect(estimateWeeklyGroceries([meal("white rice", 10, "cups (cooked)")]).purchases[0]?.packages).toBe(1);
    expect(uncooked.purchases[0]?.packages).toBe(3);
  });
  it("counts full cans and condiments from an empty pantry", () => {
    const result = estimateWeeklyGroceries([meal("no-salt-added canned corn", 1, "can"), meal("vegetable oil", 1, "tsp")]);
    expect(result.total).toBe(4.3);
    expect(result.purchases).toHaveLength(2);
  });
  it("counts the whole eggs and fruit needed for separated whites or juice", () => {
    expect(estimateWeeklyGroceries([meal("egg whites", 400)]).total).toBe(8);
    expect(estimateWeeklyGroceries([meal("egg whites", 12, "pieces")]).total).toBe(4);
    expect(estimateWeeklyGroceries([meal("lemon juice", 100)]).purchases[0]?.packages).toBe(2);
  });
  it("rejects unpriced ingredients, disguised expensive foods and unknown quantities", () => {
    expect(estimateWeeklyGroceries([meal("lobster rice", 50)]).withinBudget).toBe(false);
    expect(estimateWeeklyGroceries([meal("chicken and rice", 50)]).withinBudget).toBe(false);
    expect(estimateWeeklyGroceries([meal("white rice", 2, "handfuls")]).withinBudget).toBe(false);
    expect(estimateWeeklyGroceries([{ ingredients: null }]).withinBudget).toBe(false);
  });
  it("refuses an estimated package basket over $65", () => {
    expect(estimateWeeklyGroceries([meal("chicken", 10000)]).withinBudget).toBe(false);
  });
  it("can price a substantial varied one-person week below the cap", () => {
    const meals = [meal("dry white rice", 700), meal("rolled oats", 350), meal("chicken", 1200), meal("eggs", 10, "pieces"), meal("frozen green beans", 900), meal("carrots", 650), meal("apples", 7, "pieces"), meal("bread", 400), meal("vegetable oil", 50), meal("garlic", 12), meal("low-sodium canned tuna", 3, "cans")];
    expect(estimateWeeklyGroceries(meals).withinBudget).toBe(true);
    expect(estimateWeeklyGroceries(meals).total).toBeLessThanOrEqual(65);
  });
  it("requires bulk grains to be meaningful ingredients in multiple meals", () => {
    expect(weeklyStaplesAreReused([meal("cooked white rice", 158)])).toBe(false);
    expect(weeklyStaplesAreReused(Array.from({ length: 3 }, () => meal("cooked white rice", 158)))).toBe(true);
  });
});
