import { describe, expect, it } from "vitest";
import { mealOutputSchema } from "../../lib/mealOutput";

describe("structured recipe ingredients", () => {
  it("restricts the model to exact purchased ingredients and gram quantities", () => {
    const schema = mealOutputSchema("lunch", ["white rice"], [{ name: "white rice", maxGrams: 90 }]) as any;
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.meal_type.enum).toEqual(["lunch"]);
    const branches = schema.properties.ingredients.items.anyOf;
    expect(branches[0].properties.name.enum).toEqual(["white rice"]);
    expect(branches[0].properties.quantity.maximum).toBe(90);
    expect(branches[0].properties.quantity.minimum).toBe(0.01);
    expect(branches[0].properties.unit.enum).toEqual(["g"]);
    expect(branches[1].properties.name.enum).toEqual(["tap water"]);
    expect(branches[0].required).toEqual(["name", "quantity", "unit"]);
  });
});
