export function mealOutputSchema(
  mealType: string,
  pantry: string[],
  limits?: Array<{ name: string; maxGrams: number }>
): Record<string, unknown> {
  const ingredient = (name: string, maximum?: number) => ({
    type: "object",
    additionalProperties: false,
    properties: {
      name: { type: "string", enum: [name] },
      quantity: { type: "number", minimum: 0.01, ...(maximum !== undefined ? { maximum } : {}) },
      unit: { type: "string", enum: ["g"] },
    },
    required: ["name", "quantity", "unit"],
  });
  const items = limits?.length
    ? { anyOf: [...limits.map((limit) => ingredient(limit.name, limit.maxGrams)), ingredient("tap water")] }
    : {
        type: "object", additionalProperties: false,
        properties: {
          name: { type: "string", enum: [...pantry, "tap water"] },
          quantity: { type: "number", minimum: 0.01 },
          unit: { type: "string", enum: ["g"] },
        },
        required: ["name", "quantity", "unit"],
      };
  const properties = {
    meal_name: { type: "string" },
    meal_type: { type: "string", enum: [mealType] },
    cuisine_type: { type: "string" },
    calories: { type: "number" },
    protein_g: { type: "number" },
    potassium_mg: { type: "number" },
    sodium_mg: { type: "number" },
    phosphorus_mg: { type: "number" },
    fluid_ml: { type: "number" },
    ingredients: { type: "array", items },
    recipe_steps: { type: "array", items: { type: "string" } },
  };
  return { type: "object", additionalProperties: false, properties, required: Object.keys(properties) };
}
