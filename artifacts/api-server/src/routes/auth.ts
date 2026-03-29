import { Router, type IRouter } from "express";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { db } from "@workspace/db";
import { usersTable, preferencesTable, nutrientThresholdsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { signToken } from "../middlewares/auth";

const router: IRouter = Router();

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
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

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
  const phosphorus_mg_max = isDialysis ? 900 : 900;
  const fluid_ml_max = isDialysis && dialysis_type === "hemodialysis" ? 1000 : null;

  return {
    protein_g_max,
    potassium_mg_max,
    sodium_mg_max: 2300,
    phosphorus_mg_max,
    fluid_ml_max: fluid_ml_max ?? undefined,
  };
}

router.post("/auth/register", async (req, res) => {
  const parse = RegisterSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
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

  await db.insert(preferencesTable).values({ user_id: user.user_id, diet_type: "normal" });

  const thresholds = calcDefaultThresholds(data.ckd_stage, data.weight_kg, data.dialysis_type);
  await db.insert(nutrientThresholdsTable).values({ user_id: user.user_id, ...thresholds });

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
