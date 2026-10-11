// Planning estimates, not live retailer quotes. Count whole
// packages from an empty pantry, including oil/spices; medical limits come first.
export const WEEKLY_GROCERY_LIMIT = 65;
type Ingredient = { name: string; quantity: number; unit: string };
type Package = { name: string; pattern: RegExp; grams: number; price: number; cupGrams: number; eachGrams?: number; cookedRatio?: number; cookedCupGrams?: number; family?: string };
const PACKAGES: Package[] = [
  { name: "white rice", pattern: /\brice\b/, grams: 907, price: 3, cupGrams: 185, cookedRatio: 3, cookedCupGrams: 158 },
  { name: "rolled oats", pattern: /\boat(?:s|meal)?\b/, grams: 1190, price: 4, cupGrams: 80, cookedRatio: 3, cookedCupGrams: 234 },
  { name: "plain pasta", pattern: /\bpasta|spaghetti|macaroni|noodles\b/, grams: 454, price: 1.5, cupGrams: 100, cookedRatio: 2.5, cookedCupGrams: 140 },
  { name: "low-sodium canned chicken", pattern: /\bcanned\b.*\bchicken\b/, grams: 113, price: 2.5, cupGrams: 140, eachGrams: 113, family: "chicken" },
  { name: "chicken", pattern: /\bchicken\b/, grams: 1360, price: 11, cupGrams: 140, cookedRatio: 0.75, family: "chicken" },
  { name: "low-sodium canned tuna", pattern: /\btuna\b/, grams: 113, price: 1.5, cupGrams: 150, eachGrams: 113 },
  { name: "eggs", pattern: /\begg(?:s| whites?)?\b/, grams: 600, price: 4, cupGrams: 240, eachGrams: 50 },
  { name: "no-salt-added canned green beans", pattern: /\bcanned\b.*\bgreen beans\b/, grams: 255, price: 1.5, cupGrams: 125, eachGrams: 255, family: "green beans" },
  { name: "frozen green beans", pattern: /\bgreen beans\b/, grams: 454, price: 1.5, cupGrams: 125, family: "green beans" },
  { name: "no-salt-added canned black beans", pattern: /\b(?:black|pinto|kidney|white|cannellini) beans|\bchickpeas\b/, grams: 255, price: 1.5, cupGrams: 170, eachGrams: 255 },
  { name: "no-salt-added canned corn", pattern: /\bcorn\b(?!.*tortilla)/, grams: 285, price: 1.3, cupGrams: 160, eachGrams: 285 },
  { name: "cabbage", pattern: /\bcabbage\b/, grams: 1200, price: 3, cupGrams: 90, eachGrams: 1200 },
  { name: "carrots", pattern: /\bcarrot/, grams: 907, price: 2, cupGrams: 125, eachGrams: 70 },
  { name: "onions", pattern: /\bonion/, grams: 907, price: 3, cupGrams: 160, eachGrams: 150 },
  { name: "apples", pattern: /\bapple(?!sauce)/, grams: 1360, price: 4, cupGrams: 125, eachGrams: 180 },
  { name: "unsweetened canned peaches", pattern: /\bpeach/, grams: 250, price: 1.5, cupGrams: 150, eachGrams: 250 },
  { name: "bread", pattern: /\bbread|toast\b/, grams: 567, price: 2, cupGrams: 35, eachGrams: 28 },
  { name: "flour", pattern: /\bflour\b/, grams: 907, price: 2, cupGrams: 125 },
  { name: "tortillas", pattern: /\btortilla/, grams: 400, price: 2.5, cupGrams: 40, eachGrams: 40 },
  { name: "olive oil", pattern: /\bolive oil\b/, grams: 435, price: 6, cupGrams: 218 },
  { name: "vegetable oil", pattern: /\b(?:vegetable|canola|sunflower) oil\b/, grams: 435, price: 3, cupGrams: 218 },
  { name: "garlic", pattern: /\bgarlic\b/, grams: 85, price: 1.5, cupGrams: 136, eachGrams: 3 },
  { name: "black pepper", pattern: /\bblack pepper|\bground pepper\b/, grams: 42, price: 1.5, cupGrams: 96 },
  { name: "lemons", pattern: /\blemon/, grams: 160, price: 1, cupGrams: 244, eachGrams: 80 },
  { name: "frozen bell peppers", pattern: /\bbell pepper/, grams: 454, price: 2.5, cupGrams: 150, eachGrams: 120 },
  { name: "frozen cauliflower", pattern: /\bcauliflower/, grams: 454, price: 2, cupGrams: 107, eachGrams: 600 },
  { name: "zucchini", pattern: /\bzucchini/, grams: 454, price: 2, cupGrams: 125, eachGrams: 200 },
  { name: "cucumbers", pattern: /\bcucumber/, grams: 500, price: 2, cupGrams: 120, eachGrams: 250 },
  { name: "no-salt-added canned tomatoes", pattern: /\b(?:canned|diced|crushed)\b.*\btomato/, grams: 411, price: 1.5, cupGrams: 240, eachGrams: 411, family: "tomato" },
  { name: "tomato paste", pattern: /\btomato paste\b/, grams: 170, price: 1.5, cupGrams: 260, eachGrams: 170, family: "tomato" },
  { name: "tomatoes", pattern: /\btomato/, grams: 680, price: 3, cupGrams: 180, eachGrams: 120, family: "tomato" },
  { name: "potatoes", pattern: /\bpotato/, grams: 1360, price: 4, cupGrams: 160, eachGrams: 170 },
  { name: "eggplant", pattern: /\beggplant\b/, grams: 454, price: 2.5, cupGrams: 82, eachGrams: 454 },
  { name: "dry lentils", pattern: /\blentil/, grams: 454, price: 2, cupGrams: 192, cookedRatio: 2.5, cookedCupGrams: 198 },
  { name: "low-sodium soy sauce", pattern: /\bsoy sauce\b/, grams: 300, price: 3, cupGrams: 256 },
  { name: "vinegar", pattern: /\bvinegar\b/, grams: 473, price: 2, cupGrams: 240 },
  { name: "salt-free Italian seasoning", pattern: /\bitalian seasoning\b/, grams: 20, price: 1.5, cupGrams: 80 },
  { name: "chili powder", pattern: /\bchili powder\b/, grams: 70, price: 1.5, cupGrams: 128 },
  { name: "curry powder", pattern: /\bcurry powder\b/, grams: 70, price: 1.5, cupGrams: 128 },
  { name: "plain yogurt", pattern: /\byogurt\b/, grams: 907, price: 4, cupGrams: 245 },
  { name: "milk", pattern: /\bmilk\b/, grams: 1893, price: 4, cupGrams: 244 },
  { name: "cheese", pattern: /\bcheese\b/, grams: 227, price: 3, cupGrams: 113, eachGrams: 20 },
  ...["cumin", "paprika", "oregano", "basil", "thyme", "cinnamon", "turmeric", "ginger", "parsley"].map((name) => ({
    name, pattern: new RegExp(`\\b${name}\\b`), grams: 20, price: 1.5, cupGrams: 80, eachGrams: 2,
  })),
];
export const affordableIngredientNames = PACKAGES.map((pack) => pack.name);
export interface GroceryReservation {
  total: number;
  purchases: Array<{ name: string; packages: number; grams: number; cost: number }>;
}

// Seven servings of each slot must fit the same purchased packages. Allocate
// common breakfast/snack foods differently from lunch/dinner ingredients.
export function weeklyIngredientLimits(reservation: GroceryReservation, slot: "breakfast" | "lunch" | "dinner" | "snack") {
  return reservation.purchases.flatMap((purchase) => {
    let shares = { breakfast: 0.25, lunch: 0.3, dinner: 0.3, snack: 0.15 };
    if (purchase.name === "white rice") shares = { breakfast: 0.2, lunch: 0.35, dinner: 0.35, snack: 0.1 };
    else if (purchase.name === "rolled oats") shares = { breakfast: 0.65, lunch: 0, dinner: 0, snack: 0.35 };
    else if (purchase.name === "apples" || purchase.name === "unsweetened canned peaches") shares = { breakfast: 0.5, lunch: 0, dinner: 0, snack: 0.5 };
    else if (purchase.name === "bread") shares = { breakfast: 0.5, lunch: 0.1, dinner: 0.1, snack: 0.3 };
    else if (purchase.name === "eggs") shares = { breakfast: 0.8, lunch: 0.1, dinner: 0.1, snack: 0 };
    else if (/chicken|tuna|beans|lentils|plain pasta|cabbage|carrots|onions|tomato/.test(purchase.name)) shares = { breakfast: 0.1, lunch: 0.45, dinner: 0.45, snack: 0 };
    const maxGrams = Math.floor(purchase.grams * shares[slot] / 7 * 100) / 100;
    return maxGrams > 0 ? [{ name: purchase.name, maxGrams }] : [];
  });
}

// Reserve a varied, ordinary grocery basket before choosing recipes. Quantities
// are purchase capacities, not instructions to consume every package in a week.
export function reserveWeeklyGroceries(allowed: (name: string) => boolean): GroceryReservation {
  const counts: Record<string, number> = {
    "white rice": 2, "rolled oats": 1, "plain pasta": 1, chicken: 1, eggs: 1,
    "no-salt-added canned black beans": 2, "frozen green beans": 2,
    carrots: 1, cabbage: 1, onions: 1, apples: 1, bread: 1,
    "vegetable oil": 1, garlic: 1, "black pepper": 1, cumin: 1, paprika: 1,
    cinnamon: 1, oregano: 1, "low-sodium soy sauce": 1,
    "no-salt-added canned tomatoes": 1, lemons: 1,
  };
  if (!allowed("chicken")) counts["dry lentils"] = 2;
  if (!allowed("white rice")) counts["potatoes"] = 2;
  if (!allowed("rolled oats")) counts["flour"] = 1;
  const purchases = PACKAGES.filter((pack) => counts[pack.name] && allowed(pack.name)).map((pack) => ({
    name: pack.name, packages: counts[pack.name]!, grams: pack.grams * counts[pack.name]!,
    cost: pack.price * counts[pack.name]!,
  }));
  const cost = () => Math.round(purchases.reduce((sum, pack) => sum + pack.cost, 0) * 100) / 100;
  for (const optional of ["oregano", "paprika", "lemons", "low-sodium soy sauce"]) {
    if (cost() <= WEEKLY_GROCERY_LIMIT) break;
    const index = purchases.findIndex((item) => item.name === optional);
    if (index >= 0) purchases.splice(index, 1);
  }
  const total = cost();
  if (total > WEEKLY_GROCERY_LIMIT || !purchases.length) throw new Error("No grocery basket could be reserved within the weekly budget.");
  return { total, purchases };
}

function ingredientGrams(ingredient: Ingredient, pack: Package): number | null {
  if (typeof ingredient.unit !== "string") return null;
  const rawUnit = ingredient.unit.trim().toLowerCase().replace(/\.$/, "");
  const isCooked = /\bcooked\b/i.test(`${ingredient.name} ${rawUnit}`);
  const unit = rawUnit.replace(/\(?\b(?:cooked|uncooked|raw|dry|drained)\b\)?/g, "").trim();
  const q = ingredient.quantity;
  if (!Number.isFinite(q) || q <= 0) return null;
  let grams: number;
  if (/^(g|grams?)$/.test(unit)) grams = q;
  else if (/^(kg|kilograms?)$/.test(unit)) grams = q * 1000;
  else if (/^(oz|ounces?)$/.test(unit)) grams = q * 28.35;
  else if (/^(lb|lbs|pounds?)$/.test(unit)) grams = q * 453.6;
  else if (/^(ml|milliliters?)$/.test(unit)) grams = q * (pack.name.includes("oil") ? 0.92 : 1);
  else if (/^(cups?)$/.test(unit)) grams = q * (isCooked ? pack.cookedCupGrams ?? pack.cupGrams : pack.cupGrams);
  else if (/^(tbsp|tablespoons?)$/.test(unit)) grams = q * pack.cupGrams / 16;
  else if (/^(tsp|teaspoons?)$/.test(unit)) grams = q * pack.cupGrams / 48;
  else if (/^(pinch|pinches)$/.test(unit)) grams = q * 0.3;
  else if (/^(can|cans)$/.test(unit)) grams = q * (pack.eachGrams ?? pack.grams);
  else if (/^(pieces?|whole|each|slices?|cloves?|eggs?|medium|small|large|heads?)$/.test(unit) && pack.eachGrams) grams = q * pack.eachGrams;
  else return null; // Unknown quantities must not receive a fake zero price.
  if (isCooked && pack.cookedRatio) grams /= pack.cookedRatio;
  const countUnit = /^(pieces?|whole|each|eggs?|medium|small|large)$/.test(unit);
  if (pack.name === "eggs" && /\bwhites?\b/i.test(ingredient.name) && !countUnit) grams *= 50 / 33;
  if (pack.name === "lemons" && /\bjuice\b/i.test(ingredient.name) && !countUnit) grams *= 2;
  return grams;
}

export function estimateWeeklyGroceries(meals: Array<{ ingredients?: unknown }>) {
  const quantities = new Map<Package, number>();
  const unpriced = new Set<string>();
  for (const meal of meals) {
    if (!Array.isArray(meal.ingredients)) { unpriced.add("missing ingredient list"); continue; }
    for (const ingredient of meal.ingredients as Ingredient[]) {
      if (typeof ingredient?.name !== "string") { unpriced.add("invalid ingredient"); continue; }
      if (/^(?:tap |plain |drinking )?water$/i.test(ingredient.name.trim())) continue;
      const name = ingredient.name.toLowerCase();
      const composite = /\b(?:truffle|lobster|caviar|scallops?|pine nuts?|almond|coconut|avocado|cream|pesto|broth|stock|cakes?)\b/.test(name);
      const matches = composite ? [] : PACKAGES.filter((candidate) => candidate.pattern.test(name));
      const families = new Set(matches.map((pack) => pack.family ?? pack.name));
      const pack = families.size === 1 ? matches[0] : undefined;
      const grams = pack ? ingredientGrams(ingredient, pack) : null;
      if (!pack || grams == null) { unpriced.add(ingredient.name); continue; }
      quantities.set(pack, (quantities.get(pack) ?? 0) + grams);
    }
  }
  const purchases = [...quantities].map(([pack, grams]) => {
    // Summing gram portions can put an exact package a floating-point fraction
    // over its size. Never charge an extra package for numerical roundoff.
    const packages = Math.max(1, Math.ceil(grams / pack.grams - 1e-10));
    return { name: pack.name, packages, cost: packages * pack.price };
  });
  const total = Math.round(purchases.reduce((sum, purchase) => sum + purchase.cost, 0) * 100) / 100;
  return { total, purchases, unpriced: [...unpriced], withinBudget: unpriced.size === 0 && total <= WEEKLY_GROCERY_LIMIT,
    quantities: [...quantities].map(([pack, grams]) => ({ name: pack.name, grams })),
  };
}

export function remainingGroceries(meals: Array<{ ingredients?: unknown }>, reservation: GroceryReservation) {
  const used = new Map(estimateWeeklyGroceries(meals).quantities.map((item) => [item.name, item.grams]));
  return reservation.purchases.map((item) => ({ name: item.name, grams_remaining: Math.round(item.grams - (used.get(item.name) ?? 0)) }));
}

export function fitsReservedGroceries(meals: Array<{ ingredients?: unknown }>, reservation: GroceryReservation) {
  const basket = estimateWeeklyGroceries(meals);
  if (!basket.withinBudget) return false;
  const capacities = new Map(reservation.purchases.map((item) => [item.name, item.grams]));
  return basket.quantities.every((item) => capacities.has(item.name) && item.grams <= capacities.get(item.name)! + 0.01);
}
export function reservedGroceryViolations(meals: Array<{ ingredients?: unknown }>, reservation: GroceryReservation) {
  const capacities = new Map(reservation.purchases.map((item) => [item.name, item.grams]));
  return estimateWeeklyGroceries(meals).quantities.flatMap((item) => {
    const capacity = capacities.get(item.name);
    if (capacity === undefined) return [`${item.name}: not reserved`];
    return item.grams > capacity + 0.01 ? [`${item.name}: ${Math.round(item.grams)}g needed, ${capacity}g reserved`] : [];
  });
}
export function underusedWeeklyStaples(meals: Array<{ ingredients?: unknown }>) {
  return ["white rice", "rolled oats", "plain pasta"].flatMap((name) => {
    const pack = PACKAGES.find((item) => item.name === name)!;
    const uses = meals.filter((meal) => Array.isArray(meal.ingredients) && meal.ingredients.some((ingredient: Ingredient) =>
      pack.pattern.test(ingredient.name.toLowerCase()) && (ingredientGrams(ingredient, pack) ?? 0) >= 15
    )).length;
    return uses > 0 && uses < 3 ? [pack] : [];
  });
}
export function weeklyStaplesAreReused(meals: Array<{ ingredients?: unknown }>): boolean {
  return underusedWeeklyStaples(meals).length === 0;
}
