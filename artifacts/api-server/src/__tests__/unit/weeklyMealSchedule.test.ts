import { describe, it, expect } from "vitest";
import { WEEKLY_REPEAT_SOURCES, recipeOccurrences, reserveScheduledMeals } from "../../lib/weeklyMealSchedule";
describe("a mostly varied week with a few repeated recipes", () => {
  it("repeats four recipes twice, on different days at the same meal type", () => {
    expect(Object.keys(WEEKLY_REPEAT_SOURCES)).toHaveLength(4);
    for (const [target, source] of Object.entries(WEEKLY_REPEAT_SOURCES)) {
      expect(Number(target) % 4).toBe(source % 4);
      expect(Number(target) - source).toBeGreaterThanOrEqual(8);
      expect(recipeOccurrences(source)).toBe(2);
    }
  });
  it("reserves repeat quantities up front without counting them twice on the actual day", () => {
    const slots = Array.from({ length: 28 }, (_, slot) => WEEKLY_REPEAT_SOURCES[slot] ?? slot);
    expect(reserveScheduledMeals(slots.slice(0, 4))).toHaveLength(5);
    expect(reserveScheduledMeals(slots).sort((a, b) => a - b)).toEqual([...slots].sort((a, b) => a - b));
    expect(new Set(slots).size).toBe(24);
  });
});
