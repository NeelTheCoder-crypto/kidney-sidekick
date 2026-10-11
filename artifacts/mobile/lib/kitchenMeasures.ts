type MeasuredIngredient = { name: string; quantity: number; unit?: string | null };
type VolumeFood = { pattern: RegExp; cupGrams: number; note?: string };

// Food-specific household equivalents, not a universal grams-to-cups ratio.
// This is display-only: saved nutrition and package accounting stay unchanged.
const VOLUME_FOODS: VolumeFood[] = [
  { pattern: /\brice\b/, cupGrams: 185, note: "dry" },
  { pattern: /\boat(?:s|meal)?\b/, cupGrams: 80, note: "dry" },
  { pattern: /\bpasta|spaghetti|macaroni|noodles\b/, cupGrams: 100, note: "dry" },
  { pattern: /\bgreen beans\b/, cupGrams: 125 },
  { pattern: /\b(?:black|pinto|kidney|white|cannellini) beans|\bchickpeas\b/, cupGrams: 170 },
  { pattern: /\bcorn\b(?!.*tortilla)/, cupGrams: 160 },
  { pattern: /\bcabbage\b/, cupGrams: 90, note: "chopped" },
  { pattern: /\bcarrots?\b/, cupGrams: 125, note: "chopped" },
  { pattern: /\bonions?\b/, cupGrams: 160, note: "chopped" },
  { pattern: /\bapple(?!sauce)/, cupGrams: 125, note: "chopped" },
  { pattern: /\bpeach/, cupGrams: 150 },
  { pattern: /\bflour\b/, cupGrams: 125 },
  { pattern: /\boil\b/, cupGrams: 218 },
  { pattern: /\bgarlic\b/, cupGrams: 136, note: "minced" },
  { pattern: /\bblack pepper|\bground pepper\b/, cupGrams: 96 },
  { pattern: /\bbell pepper/, cupGrams: 150, note: "chopped" },
  { pattern: /\bcauliflower\b/, cupGrams: 107, note: "chopped" },
  { pattern: /\bzucchini\b/, cupGrams: 125, note: "chopped" },
  { pattern: /\bcucumber/, cupGrams: 120, note: "chopped" },
  { pattern: /\btomato paste\b/, cupGrams: 262 },
  { pattern: /\btomato/, cupGrams: 180 },
  { pattern: /\bpotato/, cupGrams: 150, note: "diced" },
  { pattern: /\blentils\b/, cupGrams: 192, note: "dry" },
  { pattern: /\bsoy sauce|vinegar|lemon juice\b/, cupGrams: 244 },
  { pattern: /\byogurt\b/, cupGrams: 245 },
  { pattern: /\bmilk\b/, cupGrams: 244 },
  { pattern: /\bcheese\b/, cupGrams: 113, note: "shredded" },
  { pattern: /\boregano|basil|thyme|parsley|italian seasoning\b/, cupGrams: 48 },
  { pattern: /\bcinnamon\b/, cupGrams: 125 },
  { pattern: /\bcumin|paprika|chili|curry|turmeric|ginger|seasoning|spice\b/, cupGrams: 96 },
  { pattern: /\bsalt\b/, cupGrams: 288 },
  { pattern: /\bwater\b/, cupGrams: 240 },
];

function fraction(value: number): string {
  const whole = Math.floor(value);
  const part = Math.round((value - whole) * 8);
  const fractions = ["", "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8"];
  if (part === 8) return String(whole + 1);
  return [whole || "", fractions[part]].filter(Boolean).join(" ");
}

function volume(cups: number): string {
  const teaspoons = Math.round(cups * 48 * 4) / 4;
  if (teaspoons < 0.25) return "less than 1/4 tsp";
  const wholeCups = Math.floor(teaspoons / 48);
  const remainder = teaspoons - wholeCups * 48;
  const cupFractions = [0, 12, 16, 24, 32, 36]; // quarter/third/half cups
  const cupPart = cupFractions.filter((amount) => amount <= remainder).at(-1) ?? 0;
  const cupAmount = wholeCups + cupPart / 48;
  const cupLabel = cupPart === 16 ? `${wholeCups ? `${wholeCups} ` : ""}1/3`
    : cupPart === 32 ? `${wholeCups ? `${wholeCups} ` : ""}2/3` : fraction(cupAmount);
  const left = remainder - cupPart;
  const tablespoons = Math.floor(left / 3);
  const tsp = left - tablespoons * 3;
  return [
    cupAmount ? `${cupLabel} ${cupAmount > 1 ? "cups" : "cup"}` : "",
    tablespoons ? `${tablespoons} tbsp` : "",
    tsp ? `${fraction(tsp)} tsp` : "",
  ].filter(Boolean).join(" + ");
}

export function formatIngredientMeasure(ingredient: MeasuredIngredient): string {
  const unit = (ingredient.unit ?? "").trim();
  const quantity = ingredient.quantity;
  if (!Number.isFinite(quantity) || quantity <= 0) return "";
  const normalized = unit.toLowerCase().replace(/[().]/g, "").replace(/\b(?:cooked|uncooked|raw|dry|drained|weight)\b/g, "").trim();
  if (!/^(g|grams?|kg|kilograms?|mg|milligrams?|ml|milliliters?|l|liters?|litres?)$/.test(normalized)) {
    const amount = Math.abs(quantity * 8 - Math.round(quantity * 8)) < 1e-8 ? fraction(quantity) : String(quantity);
    return `${amount}${unit ? ` ${unit}` : ""}`;
  }
  const name = ingredient.name.toLowerCase();
  if (/^(ml|milliliters?|l|liters?|litres?)$/.test(normalized)) {
    return `about ${volume(quantity * (/^(l|liters?|litres?)$/.test(normalized) ? 1000 : 1) / 240)}`;
  }
  const grams = quantity * (/^(kg|kilograms?)$/.test(normalized) ? 1000 : /^(mg|milligrams?)$/.test(normalized) ? 0.001 : 1);
  const countFoods = [
    { pattern: /\bapples?\b/, gramsEach: 180, label: "medium apple" },
    { pattern: /\bbread|toast\b/, gramsEach: 28, label: "slice" },
    { pattern: /\btortilla/, gramsEach: 40, label: "tortilla" },
    { pattern: /\blemons?\b(?!.*juice)/, gramsEach: 80, label: "medium lemon" },
    { pattern: /\bgarlic\b(?!.*powder)/, gramsEach: 3, label: "clove" },
  ];
  const counted = countFoods.find((food) => food.pattern.test(name));
  if (counted && grams / counted.gramsEach >= 0.25) {
    const amount = Math.round(grams / counted.gramsEach * 4) / 4;
    return `about ${fraction(amount)} ${counted.label}${amount > 1 ? "s" : ""}`;
  }
  if (/\begg/.test(name)) {
    const each = /\bwhite/.test(name) ? 33 : 50;
    const count = grams / each;
    if (Math.abs(count - Math.round(count)) < 0.05 && count >= 0.95) {
      const n = Math.round(count);
      return `about ${n} ${/\bwhite/.test(name) ? "egg white" : "large egg"}${n > 1 ? "s" : ""}`;
    }
    return `about ${volume(grams / 240)} (beaten)`;
  }
  if (/\bchicken|tuna|beef|pork|fish|salmon|turkey|tofu\b/.test(name)) {
    const ounces = Math.round(grams / 28.3495 * 8) / 8;
    return ounces > 0 ? `about ${fraction(ounces)} oz` : "less than 1/8 oz";
  }
  const food = VOLUME_FOODS.find((entry) => entry.pattern.test(name));
  if (food) {
    const preparation = `${name} ${unit.toLowerCase()}`;
    const cooked = /\bcooked\b/.test(preparation) && !/\buncooked\b/.test(preparation);
    const cookedDensity = /\brice\b/.test(name) ? 158 : /\boat/.test(name) ? 234 : /\bpasta|spaghetti|macaroni|noodles\b/.test(name) ? 140 : undefined;
    const note = cooked && food.note === "dry" ? "cooked" : /canned/.test(name) ? "drained" : food.note;
    return `about ${volume(grams / (cooked && cookedDensity ? cookedDensity : food.cupGrams))}${note ? ` (${note})` : ""}`;
  }
  const ounces = Math.round(grams / 28.3495 * 8) / 8;
  return ounces > 0 ? `about ${fraction(ounces)} oz` : "less than 1/8 oz";
}
