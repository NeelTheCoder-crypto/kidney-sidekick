import { openai } from "@workspace/integrations-openai-ai-server";

const AI_TIMEOUT_MS = 2_500;
const RESTAURANT_TIMEOUT_MS = 10_000;
const OCR_TIMEOUT_MS = 15_000;

export interface LabOCRResult {
  ocr_status: "success" | "low_confidence" | "failed";
  lab_entries: Array<{
    lab_type: string;
    value: number;
    unit: string;
    reference_range: string;
    confidence: number;
  }>;
  lab_date?: string;
  raw_text?: string;
}

const LAB_OCR_SYSTEM = `You are a medical document analysis assistant specialized in extracting lab results from images of lab reports.
Extract structured lab values with high accuracy. If the image is blurry, handwritten, or unclear, set low confidence scores.
Respond ONLY with valid JSON. No markdown, no explanation outside the JSON.`;

export async function extractLabsFromImage(base64Image: string, mimeType: string): Promise<LabOCRResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);
  try {
    const raw = await openai.chat.completions.create(
      {
        model: "gpt-4o",
        messages: [
          { role: "system", content: LAB_OCR_SYSTEM },
          {
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: { url: `data:${mimeType};base64,${base64Image}`, detail: "high" },
              },
              {
                type: "text",
                text: `Extract all lab test results from this image. Return JSON in this exact format:
{
  "ocr_status": "success" | "low_confidence" | "failed",
  "lab_date": "YYYY-MM-DD or null if not visible",
  "raw_text": "brief summary of visible text",
  "lab_entries": [
    {
      "lab_type": "potassium | sodium | creatinine | phosphorus | albumin | hemoglobin | bun | calcium | gfr | other_name",
      "value": <number>,
      "unit": "<unit string>",
      "reference_range": "<min>-<max> <unit> or empty string",
      "confidence": <0.0 to 1.0>
    }
  ]
}

Rules:
- Use lowercase standardized lab type names: potassium, sodium, creatinine, phosphorus, albumin, hemoglobin, bun, calcium, gfr
- For unknown lab types, use the original name in lowercase with underscores
- Set ocr_status to "low_confidence" if overall image quality or handwriting makes extraction uncertain
- Set ocr_status to "failed" if no lab values can be reliably extracted
- Set confidence per entry (0.9+ = very clear printed text, 0.5-0.8 = somewhat clear, <0.5 = uncertain)
- Return lab_date as YYYY-MM-DD if visible, otherwise omit or set to null`,
              },
            ],
          },
        ],
        max_tokens: 1000,
      },
      { signal: controller.signal }
    );
    clearTimeout(timer);
    const content = raw.choices[0]?.message?.content || "";
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return { ocr_status: "failed", lab_entries: [] };
    const parsed = JSON.parse(match[0]) as LabOCRResult;
    const anyLowConfidence = parsed.lab_entries.some((e) => e.confidence < 0.6);
    if (anyLowConfidence && parsed.ocr_status === "success") {
      parsed.ocr_status = "low_confidence";
    }
    return parsed;
  } catch (err) {
    clearTimeout(timer);
    return { ocr_status: "failed", lab_entries: [], raw_text: String(err) };
  }
}

const LAB_INTERPRETATION_SYSTEM = `You are a renal dietitian providing plain-language interpretations of lab trends for CKD patients.
Keep responses supportive, specific, and under 60 words. Do not alarm patients unnecessarily.
Do not provide medical diagnoses. Always recommend consulting their nephrologist or dietitian for concerning values.`;

export async function interpretLabTrend(
  labType: string,
  currentValue: number,
  unit: string,
  refRange: string,
  trend: "increasing" | "decreasing" | "stable",
  alertLevel: "normal" | "warning" | "critical",
  previousValues: number[]
): Promise<string> {
  const prevStr = previousValues.length > 0 ? `Previous values: ${previousValues.join(", ")} ${unit}.` : "";
  const prompt = `Lab type: ${labType}. Current value: ${currentValue} ${unit}. Reference range: ${refRange}. Trend: ${trend}. Alert: ${alertLevel}. ${prevStr}
Write a 1-2 sentence plain-language interpretation for a CKD patient.`;
  try {
    const content = await callAI(prompt, LAB_INTERPRETATION_SYSTEM, "gpt-4o-mini", 1);
    return content || `Your ${labType} is ${currentValue} ${unit}.`;
  } catch {
    return `Your ${labType} is ${currentValue} ${unit}. ${alertLevel !== "normal" ? "Please discuss this with your care team." : ""}`.trim();
  }
}

export async function callAI(
  prompt: string,
  systemPrompt: string,
  model = "gpt-4o-mini",
  maxRetries = 2
): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
    try {
      const raw = await openai.chat.completions.create(
        {
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt },
          ],
        },
        { signal: controller.signal }
      );
      clearTimeout(timer);
      return raw.choices[0]?.message?.content || "";
    } catch (err: unknown) {
      clearTimeout(timer);
      lastErr = err;
      const errName = err instanceof Error ? err.name : String(err);
      const errMsg = err instanceof Error ? err.message : String(err);
      const isRateLimit =
        errMsg.toLowerCase().includes("rate limit") || errMsg.includes("429");
      const isNetwork =
        errMsg.includes("ECONNRESET") ||
        errMsg.includes("ETIMEDOUT") ||
        errMsg.toLowerCase().includes("network");
      const isTimeout =
        errName === "AbortError" ||
        errName === "APIUserAbortError" ||
        errMsg.toLowerCase().includes("aborted") ||
        errMsg.toLowerCase().includes("timeout");
      if ((!isRateLimit && !isNetwork && !isTimeout) || attempt === maxRetries) break;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastErr;
}

function extractJSON(text: string): string {
  const match = text.match(/\{[\s\S]*\}/);
  if (match) return match[0];
  const arrMatch = text.match(/\[[\s\S]*\]/);
  if (arrMatch) return arrMatch[0];
  return text.trim();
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
  serving_size_g: number;
  serving_label: string;
  calories_per_serving: number;
  protein_g_per_serving: number;
  potassium_mg_per_serving: number;
  sodium_mg_per_serving: number;
  phosphorus_mg_per_serving: number;
  fluid_ml_per_serving: number;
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
  disliked_meal_names?: string[];
}

export async function checkFoodWithAI(
  foodName: string,
  servings: number,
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
Servings requested: ${servings}
CKD Stage: ${context.ckd_stage}${context.dialysis_type && context.dialysis_type !== "none" ? ` (on ${context.dialysis_type} dialysis)` : ""}
Comorbidities: ${comorbStr}
Daily nutrient limits: ${threshStr || "standard NKF/KDOQI guidelines"}
Already consumed today: ${todayStr}
Patient weight: ${context.weight_kg}kg

First, determine the standard serving size for this food (e.g. "1 cup (240ml)", "1 medium piece (130g)", "3 oz cooked (85g)").
Then provide nutrients for exactly 1 serving of that size.

Return JSON with this exact structure:
{
  "safety_rating": "Green" | "Yellow" | "Red",
  "serving_size_g": <grams per 1 serving as a number>,
  "serving_label": "<human-readable serving description, e.g. '1 cup (240ml)' or '3 oz cooked (85g)'>",
  "calories_per_serving": <number>,
  "protein_g_per_serving": <number>,
  "potassium_mg_per_serving": <number>,
  "sodium_mg_per_serving": <number>,
  "phosphorus_mg_per_serving": <number>,
  "fluid_ml_per_serving": <number>,
  "explanation": "<1-2 sentence clinical explanation>",
  "portion_guidance": "<specific serving size recommendation for CKD>"
}`;

  const content = await callAI(prompt, FOOD_CHECK_SYSTEM);
  return JSON.parse(extractJSON(content)) as FoodCheckAIResult;
}

function buildMealPrompt(
  mealType: "breakfast" | "lunch" | "dinner" | "snack",
  context: UserAIContext
): string {
  const cuisineStr = context.top_cuisines?.length
    ? ` Preferred cuisines: ${context.top_cuisines.join(", ")}.`
    : "";
  const threshStr = Object.entries(context.thresholds)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
  const likedStr = context.liked_meal_names?.length
    ? ` User enjoyed: ${context.liked_meal_names.slice(0, 5).join(", ")}.`
    : "";
  const dislikedStr = context.disliked_meal_names?.length
    ? ` Avoid similarity to: ${context.disliked_meal_names.slice(0, 5).join(", ")}.`
    : "";
  return `CKD Stage ${context.ckd_stage} patient, ${context.weight_kg}kg. Comorbidities: ${context.comorbidities.join(", ") || "none"}. Limits: ${threshStr || "NKF/KDOQI"}.${cuisineStr}${likedStr}${dislikedStr}
Generate 1 CKD-safe ${mealType}. Return only JSON: {"meal_name":"","meal_type":"${mealType}","cuisine_type":"","calories":0,"protein_g":0,"potassium_mg":0,"sodium_mg":0,"phosphorus_mg":0,"fluid_ml":0,"ingredients":[{"name":"","quantity":0,"unit":""}],"recipe_steps":[]}`;
}

export async function generateMealsWithAI(
  context: UserAIContext,
  mealTypes: Array<"breakfast" | "lunch" | "dinner" | "snack">
): Promise<MealAIResult[]> {
  const results: MealAIResult[] = [];
  for (const mealType of mealTypes) {
    const content = await callAI(buildMealPrompt(mealType, context), MEAL_GEN_SYSTEM);
    results.push(JSON.parse(extractJSON(content)) as MealAIResult);
  }
  return results;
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

  const prompt = `${mealStr}\n\nPatient question: ${question}`;
  const answer = await callAI(prompt, systemWithContext);
  return answer || "I was unable to answer that question. Please consult your renal dietitian.";
}

const RESTAURANT_CHECK_SYSTEM = `You are a clinical nutrition assistant specialized in Chronic Kidney Disease (CKD) dietary guidelines.
You have knowledge of real restaurant menu items and their nutritional content.
Your job is to assess whether a specific menu item from a restaurant is safe for a CKD patient.

CKD dietary limits:
- Potassium: 2000–3000 mg/day (lower for stages 4–5/dialysis)
- Sodium: ≤ 2300 mg/day for all stages
- Phosphorus: 800–1000 mg/day
- Protein: 0.55–0.8 g/kg/day (higher for dialysis: 1.0–1.2 g/kg/day)

Traffic-light ratings:
- Green: Safe, low in restricted nutrients
- Yellow: Moderate — eat in limited quantities
- Red: High in one or more restricted nutrients — avoid or strictly limit

Comorbidities to consider:
- Diabetes: limit simple sugars, refined carbs
- Hypertension: reduce sodium further
- Heart disease: limit saturated fat

Use your best knowledge of the restaurant's actual menu and nutrition data.
If you are not certain of exact values, provide your best clinical estimate.
Respond ONLY with valid JSON. No markdown, no explanation outside the JSON.`;

const RESTAURANT_ALTERNATIVE_SYSTEM = `You are a renal dietitian helping CKD patients find kidney-friendly alternatives at restaurants.
You know real restaurant menus and their nutritional content.
Your job is to recommend the single best kidney-friendly menu item from the same restaurant as an alternative.

Focus on items that are:
- Lower in potassium, sodium, and phosphorus
- Reasonable in protein (not excessively high)
- Actually available on the restaurant's current menu

Respond ONLY with valid JSON. No markdown, no explanation outside the JSON.`;

export interface RestaurantCheckAIResult {
  safety_rating: "Green" | "Yellow" | "Red";
  calories: number;
  protein_g: number;
  potassium_mg: number;
  sodium_mg: number;
  phosphorus_mg: number;
  fluid_ml: number;
  explanation: string;
  portion_guidance: string;
}

export interface RestaurantAlternativeAIResult {
  item_name: string;
  reason: string;
  potassium_mg: number;
  sodium_mg: number;
  phosphorus_mg: number;
  protein_g: number;
  calories: number;
}

async function callAIWithTimeout(
  prompt: string,
  systemPrompt: string,
  timeoutMs: number,
  model = "gpt-4o"
): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= 1; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const raw = await openai.chat.completions.create(
        {
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt },
          ],
        },
        { signal: controller.signal }
      );
      clearTimeout(timer);
      return raw.choices[0]?.message?.content || "";
    } catch (err: unknown) {
      clearTimeout(timer);
      lastErr = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isRateLimit = errMsg.toLowerCase().includes("rate limit") || errMsg.includes("429");
      const isNetwork = errMsg.includes("ECONNRESET") || errMsg.includes("ETIMEDOUT");
      if ((!isRateLimit && !isNetwork) || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw lastErr;
}

export async function checkRestaurantItemWithAI(
  restaurantName: string,
  menuItem: string,
  context: UserAIContext
): Promise<RestaurantCheckAIResult> {
  const comorbStr = context.comorbidities.length > 0 ? context.comorbidities.join(", ") : "none";
  const threshStr = Object.entries(context.thresholds)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

  const prompt = `Assess the following restaurant menu item for a CKD patient:

Restaurant: ${restaurantName}
Menu item: ${menuItem}
CKD Stage: ${context.ckd_stage}${context.dialysis_type && context.dialysis_type !== "none" ? ` (on ${context.dialysis_type} dialysis)` : ""}
Comorbidities: ${comorbStr}
Daily nutrient limits: ${threshStr || "standard NKF/KDOQI guidelines"}
Patient weight: ${context.weight_kg}kg

Use the actual nutritional content of "${menuItem}" from ${restaurantName} as served (standard portion).
Return JSON with this exact structure:
{
  "safety_rating": "Green" | "Yellow" | "Red",
  "calories": <number>,
  "protein_g": <number>,
  "potassium_mg": <number>,
  "sodium_mg": <number>,
  "phosphorus_mg": <number>,
  "fluid_ml": <number>,
  "explanation": "<1-2 sentence clinical explanation referencing the specific restaurant item>",
  "portion_guidance": "<specific advice for CKD patient, e.g. skip the sauce, order grilled not fried>"
}`;

  const content = await callAIWithTimeout(prompt, RESTAURANT_CHECK_SYSTEM, RESTAURANT_TIMEOUT_MS);
  return JSON.parse(extractJSON(content)) as RestaurantCheckAIResult;
}

export async function getRestaurantAlternativeWithAI(
  restaurantName: string,
  currentItem: string,
  currentRating: "Green" | "Yellow" | "Red",
  context: UserAIContext
): Promise<RestaurantAlternativeAIResult> {
  const comorbStr = context.comorbidities.length > 0 ? context.comorbidities.join(", ") : "none";
  const threshStr = Object.entries(context.thresholds)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

  const prompt = `A CKD patient wants to eat at ${restaurantName} but "${currentItem}" was rated ${currentRating} (not safe/borderline).

Patient profile:
- CKD Stage: ${context.ckd_stage}${context.dialysis_type && context.dialysis_type !== "none" ? ` (on ${context.dialysis_type} dialysis)` : ""}
- Comorbidities: ${comorbStr}
- Daily nutrient limits: ${threshStr || "standard NKF/KDOQI guidelines"}

Recommend the single best kidney-friendly alternative menu item from ${restaurantName}'s actual menu.
Return JSON with this exact structure:
{
  "item_name": "<exact menu item name at ${restaurantName}>",
  "reason": "<1-2 sentence explanation of why this is better for CKD, referencing key nutrient differences>",
  "potassium_mg": <estimated mg for standard serving>,
  "sodium_mg": <estimated mg for standard serving>,
  "phosphorus_mg": <estimated mg for standard serving>,
  "protein_g": <estimated g for standard serving>,
  "calories": <estimated calories for standard serving>
}`;

  const content = await callAIWithTimeout(prompt, RESTAURANT_ALTERNATIVE_SYSTEM, RESTAURANT_TIMEOUT_MS);
  return JSON.parse(extractJSON(content)) as RestaurantAlternativeAIResult;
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
    return ["No diet logs found yet. Start logging your meals to get personalized insights."];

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

  const content = await callAI(prompt, INSIGHTS_SYSTEM);
  const fallback = '{"observations":[]}';
  const parsed = JSON.parse(extractJSON(content || fallback)) as { observations: string[] };
  return parsed.observations ?? [];
}
