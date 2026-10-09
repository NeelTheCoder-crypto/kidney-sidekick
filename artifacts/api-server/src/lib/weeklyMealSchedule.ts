// Four intentional repeats, spaced apart and never more than twice per recipe.
// The remaining 24 slots have different recipes.
export const WEEKLY_REPEAT_SOURCES: Readonly<Record<number, number>> = { 17: 5, 20: 8, 26: 14, 27: 3 };
const repeatedSources = new Set(Object.values(WEEKLY_REPEAT_SOURCES));
export function recipeOccurrences(slot: number) { return repeatedSources.has(slot) ? 2 : 1; }
export function reserveScheduledMeals<T>(meals: T[]): T[] {
  return meals.flatMap((meal, slot) =>
    WEEKLY_REPEAT_SOURCES[slot] !== undefined ? [] : Array.from({ length: recipeOccurrences(slot) }, () => meal)
  );
}
