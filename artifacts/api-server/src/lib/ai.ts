import { openai } from "@workspace/integrations-openai-ai-server";

const AI_TIMEOUT_MS = 30_000;

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
    try {
      const result = await fn();
      clearTimeout(timer);
      return result;
    } catch (err: unknown) {
      clearTimeout(timer);
      lastErr = err;
      const isRetryable =
        err instanceof Error &&
        (err.message.includes("rate") ||
          err.message.includes("timeout") ||
          err.message.includes("ECONNRESET") ||
          err.name === "AbortError");
      if (!isRetryable || attempt === maxRetries) break;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw lastErr;
}

const FOOD_CHECK_SYSTEM = `You are a clinical nutrition assistant specialized in Chronic Kidney Disease (CKD) dietary guidelines.
Your job is to assess whether a food is safe for a CKD patient and provide accurate nutrient data.

CKD dietary limits to keep in mind:
- Potassium: 2000–3000 mg/day (lower for stages 4–5/dialysis)
- Sodium: ≤ 2300 mg/day for all stages
- Phosphorus: 800–1000 mg/day
- Protein: 0.55–0.8 g/kg/day depending on stage (higher for dialysis: 1.0–1.2 g/kg/day)

Traffic-light ratings:
- Green: Safe, low in restricted nutrients. No concerns.
- Yellow: Moderate — eat in limited quantities with awareness.
- Red: High in one or more restricted nutrients — avoid or strictly limit.

Comorbidities to consider:
- Diabetes: limit simple sugars, refined carbs
- Hypertension: reduce sodium further
- Heart disease: limit saturated fat

Respond ONLY with valid JSON. No markdown, no explanation outside the JSON.`;

const MEAL_GEN_SYSTEM = `You are a renal dietitian creating CKD-safe meal plans.
You must generate meals that fit within NKF/KDOQI nutrient guidelines for the user's CKD stage.
Each meal must be delicious, realistic, and culturally appropriate to the user's cuisine preferences.
Respond ONLY with valid JSON. No markdown, no explanation outside the JSON.`;

const RECIPE_QA_SYSTEM = `You are a renal dietitian assistant. Answer questions about recipes and food preparation
for CKD patients. Always consider the user's CKD stage, comorbidities, and nutrient thresholds.
Be specific, practical, and clinically accurate. Keep responses under 200 words.`;

const INSIGHTS_SYSTEM = `You are a clinical nutrition analyst for CKD patients.
Analyze the user's recent diet logs and provide 2–4 plain-language observations.
Focus on patterns that matter clinically: near-threshold days, trending overages, missing nutrients.
Be warm, supportive, and specific. Avoid generic advice. Keep each observation to 1–2 sentences.
Respond ONLY with valid JSON. No markdown, no explanation outside the JSON.`;

export interface FoodCheckAIResult {
  safety_rating: "Green" | "Yellow" | "Red";
  calories_per_100g: number;
  protein_g_per_100g: number;
  potassium_mg_per_100g: number;
  sodium_mg_per_100g: number;
  phosphorus_mg_per_100g: number;
  fluid_ml_per_100g: number;
  explanation: string;
  portion_guidance: string;
}

export interface MealAIResult {
  meal_name: string;
  meal_type: "breakfast" | "lunch" | "dinner" | "snack";
  cuisine_type: string;
  calories: number;
  protein_g: number;
  potassium_mg: number;
  sodium_mg: number;
  phosphorus_mg: number;
  fluid_ml: number;
  ingredients: Array<{ name: string; quantity: number; unit: string }>;
  recipe_steps: string[];
}

export interface UserAIContext {
  ckd_stage: number;
  weight_kg: number;
  dialysis_type?: string | null;
  comorbidities: string[];
  thresholds: {
    protein_g_max?: number | null;
    potassium_mg_max?: number | null;
    sodium_mg_max?: number | null;
    phosphorus_mg_max?: number | null;
    fluid_ml_max?: number | null;
  };
  today_totals?: {
    total_protein_g?: number | null;
    total_potassium_mg?: number | null;
    total_sodium_mg?: number | null;
    total_phosphorus_mg?: number | null;
    total_fluid_ml?: number | null;
  };
  top_cuisines?: string[];
  liked_meal_names?: string[];
}

function extractJSON(text: string): string {
  const match = text.match(/\{[\s\S]*\}/);
  if (match) return match[0];
  const arrMatch = text.match(/\[[\s\S]*\]/);
  if (arrMatch) return arrMatch[0];
  return text.trim();
}

export async function checkFoodWithAI(
  foodName: string,
  quantityG: number,
  context: UserAIContext
): Promise<FoodCheckAIResult> {
  const comorbStr = context.comorbidities.length > 0 ? context.comorbidities.join(", ") : "none";
  const threshStr = Object.entries(context.thresholds)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

  const todayStr = context.today_totals
    ? Object.entries(context.today_totals)
        .filter(([, v]) => v != null && (v as number) > 0)
        .map(([k, v]) => `${k.replace("total_", "")}: ${v}`)
        .join(", ")
    : "none logged yet";

  const prompt = `Assess the following food for a CKD patient:

Food: ${foodName}
Quantity requested: ${quantityG}g
CKD Stage: ${context.ckd_stage}${context.dialysis_type && context.dialysis_type !== "none" ? ` (on ${context.dialysis_type} dialysis)` : ""}
Comorbidities: ${comorbStr}
Daily nutrient limits: ${threshStr || "standard NKF/KDOQI guidelines"}
Already consumed today: ${todayStr}
Patient weight: ${context.weight_kg}kg

Return JSON with this exact structure:
{
  "safety_rating": "Green" | "Yellow" | "Red",
  "calories_per_100g": <number>,
  "protein_g_per_100g": <number>,
  "potassium_mg_per_100g": <number>,
  "sodium_mg_per_100g": <number>,
  "phosphorus_mg_per_100g": <number>,
  "fluid_ml_per_100g": <number>,
  "explanation": "<1-2 sentence clinical explanation>",
  "portion_guidance": "<specific serving size recommendation for CKD>"
}`;

  return withRetry(async () => {
    const raw = await openai.chat.completions.create({
      model: "gpt-5-mini",
      max_completion_tokens: 8192,
      messages: [
        { role: "system", content: FOOD_CHECK_SYSTEM },
        { role: "user", content: prompt },
      ],
    });
    const content = raw.choices[0]?.message?.content ?? "{}";
    return JSON.parse(extractJSON(content)) as FoodCheckAIResult;
  });
}

export async function generateMealsWithAI(
  context: UserAIContext,
  mealTypes: Array<"breakfast" | "lunch" | "dinner" | "snack">
): Promise<MealAIResult[]> {
  const cuisineStr = context.top_cuisines?.length
    ? `Preferred cuisines (in order): ${context.top_cuisines.join(", ")}`
    : "No cuisine preference specified";

  const likedStr = context.liked_meal_names?.length
    ? `Meals the user has liked before: ${context.liked_meal_names.slice(0, 5).join(", ")}`
    : "";

  const threshStr = Object.entries(context.thresholds)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

  const prompt = `Generate ${mealTypes.length} CKD-safe meal(s) for a patient with the following profile:

CKD Stage: ${context.ckd_stage}${context.dialysis_type && context.dialysis_type !== "none" ? ` (${context.dialysis_type} dialysis)` : ""}
Weight: ${context.weight_kg}kg
Comorbidities: ${context.comorbidities.join(", ") || "none"}
Daily limits: ${threshStr || "standard NKF/KDOQI"}
${cuisineStr}
${likedStr}
Required meal types: ${mealTypes.join(", ")}

Return a JSON array with one object per meal:
[
  {
    "meal_name": "<descriptive name>",
    "meal_type": "<breakfast|lunch|dinner|snack>",
    "cuisine_type": "<cuisine>",
    "calories": <number>,
    "protein_g": <number for whole meal>,
    "potassium_mg": <number for whole meal>,
    "sodium_mg": <number for whole meal>,
    "phosphorus_mg": <number for whole meal>,
    "fluid_ml": <number for whole meal>,
    "ingredients": [{"name": "<item>", "quantity": <number>, "unit": "<g|ml|tsp|tbsp|cup|piece>"}],
    "recipe_steps": ["<step 1>", "<step 2>", ...]
  }
]`;

  return withRetry(async () => {
    const raw = await openai.chat.completions.create({
      model: "gpt-5-mini",
      max_completion_tokens: 8192,
      messages: [
        { role: "system", content: MEAL_GEN_SYSTEM },
        { role: "user", content: prompt },
      ],
    });
    const content = raw.choices[0]?.message?.content ?? "[]";
    const parsed = JSON.parse(extractJSON(content)) as MealAIResult[];
    return Array.isArray(parsed) ? parsed : [parsed];
  });
}

export async function answerRecipeQuestion(
  question: string,
  context: UserAIContext,
  mealContext?: { meal_name: string; ingredients?: unknown; recipe_steps?: unknown }
): Promise<string> {
  const mealStr = mealContext
    ? `Recipe: ${mealContext.meal_name}\nIngredients: ${JSON.stringify(mealContext.ingredients)}\nSteps: ${JSON.stringify(mealContext.recipe_steps)}`
    : "No specific recipe provided — answer the general question.";

  const comorbStr = context.comorbidities.length > 0 ? context.comorbidities.join(", ") : "none";
  const threshStr = Object.entries(context.thresholds)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

  const systemWithContext = `${RECIPE_QA_SYSTEM}

Patient profile:
- CKD Stage: ${context.ckd_stage}${context.dialysis_type && context.dialysis_type !== "none" ? ` (${context.dialysis_type} dialysis)` : ""}
- Comorbidities: ${comorbStr}
- Daily nutrient limits: ${threshStr || "standard NKF/KDOQI"}`;

  const prompt = `${mealStr}

Patient question: ${question}`;

  return withRetry(async () => {
    const raw = await openai.chat.completions.create({
      model: "gpt-5-mini",
      max_completion_tokens: 8192,
      messages: [
        { role: "system", content: systemWithContext },
        { role: "user", content: prompt },
      ],
    });
    return (
      raw.choices[0]?.message?.content ||
      "I was unable to answer that question. Please consult your renal dietitian."
    );
  });
}

export async function generateInsights(
  context: UserAIContext,
  logs: Array<{
    log_date: string;
    total_calories?: number | null;
    total_protein_g?: number | null;
    total_potassium_mg?: number | null;
    total_sodium_mg?: number | null;
    total_phosphorus_mg?: number | null;
    total_fluid_ml?: number | null;
  }>
): Promise<string[]> {
  if (logs.length === 0)
    return [
      "No diet logs found yet. Start logging your meals to get personalized insights.",
    ];

  const threshStr = Object.entries(context.thresholds)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

  const logsStr = logs
    .map(
      (l) =>
        `${l.log_date}: protein=${l.total_protein_g?.toFixed(1)}g, potassium=${l.total_potassium_mg?.toFixed(0)}mg, sodium=${l.total_sodium_mg?.toFixed(0)}mg, phosphorus=${l.total_phosphorus_mg?.toFixed(0)}mg, calories=${l.total_calories?.toFixed(0)}kcal`
    )
    .join("\n");

  const prompt = `Patient profile:
CKD Stage ${context.ckd_stage}${context.dialysis_type && context.dialysis_type !== "none" ? ` (${context.dialysis_type} dialysis)` : ""}
Daily limits: ${threshStr || "standard NKF/KDOQI"}

Last ${logs.length} days of diet logs:
${logsStr}

Return a JSON object:
{
  "observations": ["<observation 1>", "<observation 2>", ...]
}`;

  return withRetry(async () => {
    const raw = await openai.chat.completions.create({
      model: "gpt-5-mini",
      max_completion_tokens: 8192,
      messages: [
        { role: "system", content: INSIGHTS_SYSTEM },
        { role: "user", content: prompt },
      ],
    });
    const content = raw.choices[0]?.message?.content ?? '{"observations":[]}';
    const parsed = JSON.parse(extractJSON(content)) as { observations: string[] };
    return parsed.observations ?? [];
  });
}
