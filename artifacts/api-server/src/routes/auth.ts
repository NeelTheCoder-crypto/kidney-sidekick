import { Router, type IRouter } from "express";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { db } from "@workspace/db";
import { usersTable, preferencesTable, nutrientThresholdsTable, foodExclusionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { signToken } from "../middlewares/auth";

const router: IRouter = Router();

const NutrientLevelSchema = z.enum(["low", "standard", "high"]).optional();

const RegisterSchema = z.object({
  username: z.string().min(2).max(50),
  email: z.string().email(),
  password: z.string().min(8),
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  gender: z.enum(["male", "female", "other"]),
  height_cm: z.number().positive(),
  weight_kg: z.number().positive(),
  ckd_stage: z.number().int().min(1).max(5),
  dialysis_type: z.enum(["hemodialysis", "peritoneal", "home", "none"]).optional(),
  calories_level: NutrientLevelSchema,
  protein_level: NutrientLevelSchema,
  potassium_level: NutrientLevelSchema,
  phosphorus_level: NutrientLevelSchema,
  sodium_level: NutrientLevelSchema,
  fluid_level: NutrientLevelSchema,
  food_exclusions: z.array(z.string().max(100)).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

type NutrientLevel = "low" | "standard" | "high";

const REGISTER_FIELD_ERRORS: Record<string, string> = {
  username: "Name: enter between 2 and 50 characters.",
  email: "Email: enter a valid email address, such as name@example.com.",
  password: "Password: use at least 8 characters.",
  date_of_birth: "Date of birth: enter year-month-day, for example 1950-06-15.",
  gender: "Gender: choose one of the listed options.",
  height_cm: "Height: enter a positive number in centimeters.",
  weight_kg: "Weight: enter a positive number in kilograms.",
  ckd_stage: "Kidney disease stage: choose a stage from 1 to 5.",
  dialysis_type: "Dialysis: choose one of the listed options.",
  calories_level: "Calories: choose Low, Standard, or High.",
  protein_level: "Protein: choose Low, Standard, or High.",
  potassium_level: "Potassium: choose Low, Standard, or High.",
  phosphorus_level: "Phosphorus: choose Low, Standard, or High.",
  sodium_level: "Sodium: choose Low, Standard, or High.",
  fluid_level: "Fluid: choose Low, Standard, or High.",
  food_exclusions: "Food exclusions: each food name must be no longer than 100 characters.",
};

function calcDefaultThresholds(ckd_stage: number, weight_kg: number, dialysis_type?: string) {
  const isDialysis = dialysis_type && dialysis_type !== "none";

  let protein_g_max: number;
  if (isDialysis) {
    protein_g_max = 1.1 * weight_kg;
  } else if (ckd_stage <= 3) {
    protein_g_max = 0.7 * weight_kg;
  } else if (ckd_stage === 4) {
    protein_g_max = 0.6 * weight_kg;
  } else {
    protein_g_max = 0.575 * weight_kg;
  }

  const potassium_mg_max = isDialysis || ckd_stage >= 4 ? 2500 : 3000;
  const phosphorus_mg_max = 900;
  const fluid_ml_max = isDialysis && dialysis_type === "hemodialysis" ? 1000 : null;

  return {
    protein_g_max,
    potassium_mg_max,
    sodium_mg_max: 2300,
    phosphorus_mg_max,
    fluid_ml_max: fluid_ml_max ?? undefined,
  };
}

function applyNutrientLevel(
  defaults: ReturnType<typeof calcDefaultThresholds>,
  weight_kg: number,
  opts: {
    calories_level?: NutrientLevel;
    protein_level?: NutrientLevel;
    potassium_level?: NutrientLevel;
    phosphorus_level?: NutrientLevel;
    sodium_level?: NutrientLevel;
    fluid_level?: NutrientLevel;
  }
) {
  const CALORIES_MAP: Record<NutrientLevel, number> = { low: 1600, standard: 2000, high: 2400 };
  const PROTEIN_MAP: Record<NutrientLevel, number> = {
    low: 0.6 * weight_kg,
    standard: defaults.protein_g_max,
    high: 1.2 * weight_kg,
  };
  const POTASSIUM_MAP: Record<NutrientLevel, number> = { low: 1500, standard: 2500, high: 3500 };
  const PHOSPHORUS_MAP: Record<NutrientLevel, number> = { low: 700, standard: 900, high: 1200 };
  const SODIUM_MAP: Record<NutrientLevel, number> = { low: 1500, standard: 2300, high: 3000 };
  const FLUID_MAP: Record<NutrientLevel, number> = { low: 500, standard: 1500, high: 2500 };

  return {
    calories_max: CALORIES_MAP[opts.calories_level ?? "standard"],
    protein_g_max: opts.protein_level ? PROTEIN_MAP[opts.protein_level] : defaults.protein_g_max,
    potassium_mg_max: opts.potassium_level ? POTASSIUM_MAP[opts.potassium_level] : defaults.potassium_mg_max,
    phosphorus_mg_max: opts.phosphorus_level ? PHOSPHORUS_MAP[opts.phosphorus_level] : defaults.phosphorus_mg_max,
    sodium_mg_max: opts.sodium_level ? SODIUM_MAP[opts.sodium_level] : defaults.sodium_mg_max,
    fluid_ml_max: opts.fluid_level ? FLUID_MAP[opts.fluid_level] : defaults.fluid_ml_max,
  };
}

function proteinLevelToDietType(level?: NutrientLevel): "high" | "normal" | "low" {
  if (level === "low") return "low";
  if (level === "high") return "high";
  return "normal";
}

router.post("/auth/register", async (req, res) => {
  const parse = RegisterSchema.safeParse(req.body);
  if (!parse.success) {
    const messages = [...new Set(parse.error.issues.map((issue) =>
      REGISTER_FIELD_ERRORS[String(issue.path[0])] ?? "Please check your account details."
    ))];
    res.status(400).json({ error: messages.join(" "), details: parse.error.issues });
    return;
  }

  const data = parse.data;

  const existing = await db
    .select({ user_id: usersTable.user_id })
    .from(usersTable)
    .where(eq(usersTable.email, data.email))
    .limit(1);

  if (existing.length > 0) {
    res.status(409).json({ error: "An account with this email already exists" });
    return;
  }

  const password_hash = await bcrypt.hash(data.password, 12);

  const [user] = await db
    .insert(usersTable)
    .values({
      username: data.username,
      email: data.email,
      password_hash,
      date_of_birth: data.date_of_birth,
      gender: data.gender,
      height_cm: data.height_cm,
      weight_kg: data.weight_kg,
      ckd_stage: data.ckd_stage,
      dialysis_type: data.dialysis_type ?? "none",
    })
    .returning();

  const diet_type = proteinLevelToDietType(data.protein_level);
  await db.insert(preferencesTable).values({ user_id: user.user_id, diet_type });

  const defaults = calcDefaultThresholds(data.ckd_stage, data.weight_kg, data.dialysis_type);
  const thresholds = applyNutrientLevel(defaults, data.weight_kg, {
    calories_level: data.calories_level,
    protein_level: data.protein_level,
    potassium_level: data.potassium_level,
    phosphorus_level: data.phosphorus_level,
    sodium_level: data.sodium_level,
    fluid_level: data.fluid_level,
  });
  await db.insert(nutrientThresholdsTable).values({ user_id: user.user_id, ...thresholds });

  if (data.food_exclusions && data.food_exclusions.length > 0) {
    await db.insert(foodExclusionsTable).values(
      data.food_exclusions.map((food_item) => ({ user_id: user.user_id, food_item }))
    );
  }

  const token = signToken({ user_id: user.user_id, email: user.email });

  res.status(201).json({
    message: "Account created successfully",
    token,
    user: {
      user_id: user.user_id,
      username: user.username,
      email: user.email,
      ckd_stage: user.ckd_stage,
      dialysis_type: user.dialysis_type,
    },
  });
});

router.post("/auth/login", async (req, res) => {
  const parse = LoginSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const { email, password } = parse.data;

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, email))
    .limit(1);

  if (!user) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const token = signToken({ user_id: user.user_id, email: user.email });

  res.json({
    message: "Login successful",
    token,
    user: {
      user_id: user.user_id,
      username: user.username,
      email: user.email,
      ckd_stage: user.ckd_stage,
      dialysis_type: user.dialysis_type,
    },
  });
});

export default router;
