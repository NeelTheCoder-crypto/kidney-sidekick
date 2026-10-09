import { describe, it, expect } from "vitest";
import { hasExcludedFood } from "../../lib/exclusions";
describe("exclusion warnings", () => {
  it("matches the food and ingredient-family aliases", () => {
    expect(hasExcludedFood("almonds", ["nuts"])).toBe(true);
    expect(hasExcludedFood("Contains MILK and egg", ["dairy"])).toBe(true);
    expect(hasExcludedFood("white rice", ["white rice"])).toBe(true);
  });
  it("does not treat a substring as an ingredient", () => {
    expect(hasExcludedFood("donuts", ["nuts"])).toBe(false);
    expect(hasExcludedFood("eggplant", ["egg"])).toBe(false);
  });
});
