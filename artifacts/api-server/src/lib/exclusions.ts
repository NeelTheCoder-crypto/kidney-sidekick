const ALIASES: Record<string, string[]> = {
  dairy: ["milk", "cheese", "cheeseburger", "cheesecake", "cheddar", "mozzarella", "parmesan", "yogurt", "butter", "cream", "whey", "casein"],
  nuts: ["almond", "almonds", "walnut", "walnuts", "pecan", "pecans", "cashew", "cashews", "pistachio", "pistachios", "peanut", "peanuts"],
  fish: ["tuna", "salmon", "anchovy", "anchovies", "cod", "tilapia"],
  eggs: ["egg", "mayonnaise", "mayo", "aioli"],
  egg: ["eggs", "mayonnaise", "mayo", "aioli"],
  gluten: ["wheat", "barley", "rye", "malt", "bread", "pasta"],
  soy: ["soya", "tofu", "edamame", "miso"],
  shellfish: ["shrimp", "prawn", "crab", "lobster", "scallop", "scallops"],
};
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function hasExcludedFood(description: string, exclusions: string[]): boolean {
  const text = ` ${normalize(description)} `;
  return exclusions.some((raw) => {
    const exclusion = normalize(raw);
    return exclusion.length > 0 && [exclusion, ...(ALIASES[exclusion] ?? [])]
      .some((term) => [term, ...(term.endsWith("s") && term.length > 3 ? [term.slice(0, -1)] : [`${term}s`])]
        .some((variant) => text.includes(` ${variant} `)));
  });
}
