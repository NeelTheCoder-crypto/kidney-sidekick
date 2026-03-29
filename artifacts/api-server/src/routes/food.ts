import { Router, type IRouter } from "express";
import { z } from "zod";

const router: IRouter = Router();

const FoodCheckRequestSchema = z.object({
  food_name: z.string().min(1),
});

type SafetyRating = "Green" | "Yellow" | "Red";

interface NutrientData {
  potassium_mg: number;
  sodium_mg: number;
  protein_g: number;
}

interface FoodEntry {
  nutrients: NutrientData;
  rating: SafetyRating;
  explanation: string;
}

const FOOD_DATABASE: Record<string, FoodEntry> = {
  apple: {
    nutrients: { potassium_mg: 107, sodium_mg: 1, protein_g: 0.3 },
    rating: "Green",
    explanation:
      "Apples are low in potassium, sodium, and protein — a great choice for CKD patients.",
  },
  blueberry: {
    nutrients: { potassium_mg: 77, sodium_mg: 1, protein_g: 0.7 },
    rating: "Green",
    explanation:
      "Blueberries are kidney-friendly superfoods — very low in potassium and sodium.",
  },
  strawberry: {
    nutrients: { potassium_mg: 153, sodium_mg: 1, protein_g: 0.7 },
    rating: "Green",
    explanation:
      "Strawberries are low in potassium and sodium, making them safe for CKD patients.",
  },
  cabbage: {
    nutrients: { potassium_mg: 170, sodium_mg: 13, protein_g: 1.3 },
    rating: "Green",
    explanation:
      "Cabbage is a low-potassium vegetable and a great kidney-friendly option.",
  },
  cauliflower: {
    nutrients: { potassium_mg: 299, sodium_mg: 30, protein_g: 2.0 },
    rating: "Green",
    explanation:
      "Cauliflower has moderate potassium but overall is safe for most CKD diets.",
  },
  white_rice: {
    nutrients: { potassium_mg: 26, sodium_mg: 0, protein_g: 2.7 },
    rating: "Green",
    explanation:
      "White rice is very low in potassium and sodium — ideal for CKD patients.",
  },
  egg_white: {
    nutrients: { potassium_mg: 54, sodium_mg: 55, protein_g: 3.6 },
    rating: "Green",
    explanation:
      "Egg whites provide high-quality protein with low phosphorus — a preferred protein source in CKD.",
  },
  chicken: {
    nutrients: { potassium_mg: 220, sodium_mg: 70, protein_g: 31 },
    rating: "Yellow",
    explanation:
      "Chicken is a good protein source but has moderate potassium. Limit portion size and avoid processed or seasoned varieties.",
  },
  salmon: {
    nutrients: { potassium_mg: 628, sodium_mg: 59, protein_g: 25 },
    rating: "Yellow",
    explanation:
      "Salmon is nutritious but higher in potassium. Eat in moderation and limit to small servings.",
  },
  bread: {
    nutrients: { potassium_mg: 115, sodium_mg: 400, protein_g: 9 },
    rating: "Yellow",
    explanation:
      "Regular bread can be high in sodium. Choose low-sodium white bread and watch portion sizes.",
  },
  banana: {
    nutrients: { potassium_mg: 422, sodium_mg: 1, protein_g: 1.3 },
    rating: "Red",
    explanation:
      "Bananas are very high in potassium and should be avoided or strictly limited in CKD.",
  },
  potato: {
    nutrients: { potassium_mg: 897, sodium_mg: 10, protein_g: 4.3 },
    rating: "Red",
    explanation:
      "Potatoes are extremely high in potassium. Avoid or use leaching techniques to reduce potassium content.",
  },
  tomato: {
    nutrients: { potassium_mg: 427, sodium_mg: 9, protein_g: 1.1 },
    rating: "Red",
    explanation:
      "Tomatoes are high in potassium. Limit intake and avoid tomato-based sauces and juices.",
  },
  orange: {
    nutrients: { potassium_mg: 237, sodium_mg: 0, protein_g: 1.2 },
    rating: "Yellow",
    explanation:
      "Oranges and orange juice are moderately high in potassium. Enjoy only in small amounts.",
  },
  spinach: {
    nutrients: { potassium_mg: 558, sodium_mg: 65, protein_g: 2.9 },
    rating: "Red",
    explanation:
      "Spinach is very high in potassium and phosphorus — limit or avoid in CKD diets.",
  },
  avocado: {
    nutrients: { potassium_mg: 708, sodium_mg: 7, protein_g: 2.0 },
    rating: "Red",
    explanation:
      "Avocados are extremely high in potassium — avoid or limit to very small portions.",
  },
  processed_cheese: {
    nutrients: { potassium_mg: 119, sodium_mg: 1100, protein_g: 17 },
    rating: "Red",
    explanation:
      "Processed cheese is very high in sodium and phosphorus — not recommended for CKD patients.",
  },
  whole_milk: {
    nutrients: { potassium_mg: 349, sodium_mg: 105, protein_g: 8 },
    rating: "Red",
    explanation:
      "Whole milk is high in potassium and phosphorus. Use only in small amounts or choose non-dairy alternatives.",
  },
};

function evaluateFood(foodName: string): {
  food_name: string;
  safety_rating: SafetyRating;
  nutrients: NutrientData;
  explanation: string;
} {
  const normalized = foodName.toLowerCase().trim().replace(/\s+/g, "_");

  const entry = FOOD_DATABASE[normalized];
  if (entry) {
    return {
      food_name: foodName,
      safety_rating: entry.rating,
      nutrients: entry.nutrients,
      explanation: entry.explanation,
    };
  }

  const partialMatch = Object.keys(FOOD_DATABASE).find((key) =>
    normalized.includes(key) || key.includes(normalized)
  );

  if (partialMatch) {
    const matched = FOOD_DATABASE[partialMatch];
    return {
      food_name: foodName,
      safety_rating: matched.rating,
      nutrients: matched.nutrients,
      explanation: matched.explanation,
    };
  }

  return {
    food_name: foodName,
    safety_rating: "Yellow",
    nutrients: { potassium_mg: 0, sodium_mg: 0, protein_g: 0 },
    explanation:
      `"${foodName}" is not in our database. As a general guideline, consult your renal dietitian before consuming unfamiliar foods. When in doubt, stick to known kidney-friendly options.`,
  };
}

router.get("/", (_req, res) => {
  res.json({
    name: "Kidney Sidekick API",
    version: "1.0.0",
    description:
      "Food safety checker for Chronic Kidney Disease (CKD) patients using a traffic light system.",
    endpoints: {
      "GET /api/": "API info",
      "POST /api/food/check": "Check if a food is safe for CKD patients",
    },
    traffic_light: {
      Green: "Safe to eat — low in potassium, sodium, and protein",
      Yellow: "Eat in moderation — some nutrients require attention",
      Red: "Avoid or strictly limit — high in potassium, sodium, or phosphorus",
    },
  });
});

router.post("/food/check", (req, res) => {
  const parseResult = FoodCheckRequestSchema.safeParse(req.body);

  if (!parseResult.success) {
    res.status(400).json({
      error: "Invalid request body",
      details: parseResult.error.issues,
    });
    return;
  }

  const { food_name } = parseResult.data;
  const result = evaluateFood(food_name);

  res.json({
    food_name: result.food_name,
    safety_rating: result.safety_rating,
    nutrients: result.nutrients,
    explanation: result.explanation,
  });
});

export default router;
