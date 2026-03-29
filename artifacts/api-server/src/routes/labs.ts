import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { labReportsTable, nutrientThresholdsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

const LabEntrySchema = z.object({
  lab_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lab_type: z.string().min(1).max(50),
  value: z.number(),
  unit: z.string().max(20).optional(),
  reference_range: z.string().max(50).optional(),
  ocr_text: z.string().optional(),
});

const LabReferenceRanges: Record<string, { min: number; max: number; unit: string }> = {
  potassium: { min: 3.5, max: 5.0, unit: "mmol/L" },
  sodium: { min: 136, max: 145, unit: "mmol/L" },
  creatinine: { min: 0.6, max: 1.2, unit: "mg/dL" },
  phosphorus: { min: 2.5, max: 4.5, unit: "mg/dL" },
  albumin: { min: 3.5, max: 5.0, unit: "g/dL" },
  hemoglobin: { min: 12.0, max: 17.5, unit: "g/dL" },
  bun: { min: 7, max: 20, unit: "mg/dL" },
  calcium: { min: 8.5, max: 10.2, unit: "mg/dL" },
  gfr: { min: 60, max: 120, unit: "mL/min/1.73m²" },
};

function computeAlertLevel(lab_type: string, value: number): "normal" | "warning" | "critical" {
  const ref = LabReferenceRanges[lab_type.toLowerCase()];
  if (!ref) return "normal";
  const { min, max } = ref;
  const range = max - min;
  if (value < min - range * 0.2 || value > max + range * 0.2) return "critical";
  if (value < min || value > max) return "warning";
  return "normal";
}

function computeTrend(values: number[]): "increasing" | "decreasing" | "stable" {
  if (values.length < 2) return "stable";
  const last = values[values.length - 1];
  const prev = values[values.length - 2];
  const delta = Math.abs(last - prev) / (prev || 1);
  if (delta < 0.05) return "stable";
  return last > prev ? "increasing" : "decreasing";
}

router.post("/labs/upload", requireAuth, async (req, res) => {
  const parse = LabEntrySchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const user_id = req.user!.user_id;
  const data = parse.data;
  const ref = LabReferenceRanges[data.lab_type.toLowerCase()];

  const previousLabs = await db
    .select({ value: labReportsTable.value })
    .from(labReportsTable)
    .where(eq(labReportsTable.user_id, user_id))
    .orderBy(desc(labReportsTable.lab_date));

  const previousValues = previousLabs.map((l) => l.value);
  const allValues = [...previousValues, data.value];
  const trend = computeTrend(allValues);
  const alert_level = computeAlertLevel(data.lab_type, data.value);

  const [report] = await db
    .insert(labReportsTable)
    .values({
      user_id,
      lab_date: data.lab_date,
      lab_type: data.lab_type,
      value: data.value,
      unit: data.unit ?? ref?.unit,
      reference_range: data.reference_range ?? (ref ? `${ref.min}–${ref.max} ${ref.unit}` : undefined),
      trend_analysis: {
        previous_values: previousValues.slice(0, 5),
        trend,
        alert_level,
      },
      ocr_text: data.ocr_text,
    })
    .returning();

  if (alert_level !== "normal") {
    const [thresholds] = await db
      .select()
      .from(nutrientThresholdsTable)
      .where(eq(nutrientThresholdsTable.user_id, user_id))
      .limit(1);

    if (thresholds && data.lab_type.toLowerCase() === "potassium") {
      const newLimit = alert_level === "critical"
        ? Math.min(thresholds.potassium_mg_max ?? 3000, 2000)
        : Math.min(thresholds.potassium_mg_max ?? 3000, 2500);
      await db
        .update(nutrientThresholdsTable)
        .set({ potassium_mg_max: newLimit, updated_at: new Date() })
        .where(eq(nutrientThresholdsTable.threshold_id, thresholds.threshold_id));
    }
  }

  res.status(201).json({
    message: "Lab result recorded",
    report,
    analysis: {
      lab_type: data.lab_type,
      current_value: data.value,
      unit: data.unit ?? ref?.unit,
      trend,
      alert_level,
      recommendation: alert_level === "critical"
        ? `Your ${data.lab_type} is outside safe range. Please consult your nephrologist immediately.`
        : alert_level === "warning"
        ? `Your ${data.lab_type} is slightly outside normal range. Monitor closely and follow your renal diet.`
        : `Your ${data.lab_type} is within normal range. Keep maintaining your current diet.`,
    },
  });
});

router.get("/labs/trends", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const { lab_type } = req.query;

  let labs;
  if (lab_type && typeof lab_type === "string") {
    labs = await db
      .select()
      .from(labReportsTable)
      .where(eq(labReportsTable.user_id, user_id))
      .orderBy(desc(labReportsTable.lab_date));
    labs = labs.filter((l) => l.lab_type.toLowerCase() === lab_type.toLowerCase());
  } else {
    labs = await db
      .select()
      .from(labReportsTable)
      .where(eq(labReportsTable.user_id, user_id))
      .orderBy(desc(labReportsTable.lab_date));
  }

  const groupedByType: Record<string, typeof labs> = {};
  for (const lab of labs) {
    if (!groupedByType[lab.lab_type]) groupedByType[lab.lab_type] = [];
    groupedByType[lab.lab_type].push(lab);
  }

  const trends = Object.entries(groupedByType).map(([type, entries]) => {
    const values = entries.map((e) => e.value);
    const trend = computeTrend(values);
    const latest = entries[0];
    return {
      lab_type: type,
      current_value: latest.value,
      unit: latest.unit,
      reference_range: latest.reference_range,
      trend,
      alert_level: computeAlertLevel(type, latest.value),
      data_points: entries.map((e) => ({ date: e.lab_date, value: e.value })),
    };
  });

  res.json({ trends, count: trends.length });
});

export default router;
