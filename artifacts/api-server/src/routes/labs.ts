import { Router, type IRouter } from "express";
import { z } from "zod";
import multer from "multer";
import { db } from "@workspace/db";
import { labReportsTable, nutrientThresholdsTable } from "@workspace/db";
import { eq, desc, and } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import { extractLabsFromImage, interpretLabTrend } from "../lib/ai";
import {
  validateAndRespond,
  GetLabTrendsResponseSchema,
  LabUploadResponseSchema,
} from "../lib/responseValidation";

const router: IRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error("Only JPEG, PNG, WebP, and HEIC images are allowed"));
  },
});

const ManualLabEntrySchema = z.object({
  lab_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lab_type: z.string().min(1).max(50),
  value: z
    .union([z.number(), z.string().transform(Number)])
    .refine((v) => Number.isFinite(v) && v > 0, { message: "value must be a positive finite number" }),
  unit: z.string().max(20).optional(),
  reference_range: z.string().max(50).optional(),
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

const LAB_NUTRIENT_MAP: Record<string, string> = {
  potassium: "potassium_mg_max",
  sodium: "sodium_mg_max",
  phosphorus: "phosphorus_mg_max",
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

async function storeLabEntry(
  user_id: string,
  lab_type: string,
  value: number,
  unit: string | undefined,
  reference_range: string | undefined,
  lab_date: string,
  ocr_text?: string
) {
  const key = lab_type.toLowerCase();
  const ref = LabReferenceRanges[key];

  const previousLabs = await db
    .select({ value: labReportsTable.value })
    .from(labReportsTable)
    .where(and(eq(labReportsTable.user_id, user_id), eq(labReportsTable.lab_type, key)))
    .orderBy(desc(labReportsTable.lab_date), desc(labReportsTable.upload_date), desc(labReportsTable.lab_report_id))
    .limit(10);

  const previousValues = previousLabs.map((l) => l.value);
  const chronologicalPrev = [...previousValues].reverse();
  const allValues = [...chronologicalPrev, value];
  const trend = computeTrend(allValues);
  const alert_level = computeAlertLevel(key, value);
  const resolvedUnit = unit || ref?.unit;
  const resolvedRange = reference_range || (ref ? `${ref.min}–${ref.max} ${ref.unit}` : undefined);

  const [report] = await db
    .insert(labReportsTable)
    .values({
      user_id,
      lab_date,
      lab_type: key,
      value,
      unit: resolvedUnit,
      reference_range: resolvedRange,
      trend_analysis: { previous_values: previousValues.slice(0, 5), trend, alert_level },
      ocr_text,
    })
    .returning();

  return { report, trend, alert_level, previous_values: previousValues };
}

const DAILY_INTAKE_DEFAULTS: Record<string, { default_mg: number; min_mg: number; max_mg: number }> = {
  potassium:  { default_mg: 2500, min_mg: 1500, max_mg: 3500 },
  sodium:     { default_mg: 2300, min_mg: 1000, max_mg: 3000 },
  phosphorus: { default_mg: 900,  min_mg: 600,  max_mg: 1200 },
};

async function suggestThresholdAdjustment(
  user_id: string,
  lab_type: string,
  alert_level: "normal" | "warning" | "critical"
) {
  if (alert_level === "normal") return null;
  const nutrientKey = LAB_NUTRIENT_MAP[lab_type.toLowerCase()];
  if (!nutrientKey) return null;

  const intake = DAILY_INTAKE_DEFAULTS[lab_type.toLowerCase()];
  if (!intake) return null;

  const [thresholds] = await db
    .select()
    .from(nutrientThresholdsTable)
    .where(eq(nutrientThresholdsTable.user_id, user_id))
    .limit(1);

  const currentVal = thresholds?.[nutrientKey as keyof typeof thresholds] as number | null | undefined;
  const baseline = currentVal ?? intake.default_mg;

  const reductionFactor = alert_level === "critical" ? 0.80 : 0.90;
  const rawSuggested = Math.round(baseline * reductionFactor / 50) * 50;
  const suggestedMgMax = Math.min(Math.max(rawSuggested, intake.min_mg), intake.max_mg);

  if (currentVal != null && suggestedMgMax >= currentVal) return null;

  return {
    nutrient: nutrientKey,
    current_max: currentVal ?? null,
    suggested_max: suggestedMgMax,
    reason: alert_level === "critical"
      ? `Your ${lab_type} is critically elevated. Reducing your daily ${lab_type.replace(/_/g, " ")} intake limit may help protect your kidneys.`
      : `Your ${lab_type} is slightly above normal range. A modest reduction in your daily ${lab_type.replace(/_/g, " ")} limit may be beneficial.`,
  };
}

router.post("/labs/upload", requireAuth, upload.single("image"), async (req, res) => {
  const user_id = req.user!.user_id;

  if (req.file) {
    const base64Image = req.file.buffer.toString("base64");
    const mimeType = req.file.mimetype;

    const ocr = await extractLabsFromImage(base64Image, mimeType);

    if (ocr.ocr_status === "failed" || ocr.lab_entries.length === 0) {
      res.status(422).json({
        ocr_status: "failed",
        message: "Could not extract lab values from this image. Please use manual entry.",
        lab_entries: [],
      });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const lab_date = ocr.lab_date && /^\d{4}-\d{2}-\d{2}$/.test(ocr.lab_date) ? ocr.lab_date : today;

    const storedEntries = [];
    const analyses = [];
    const threshold_suggestions = [];

    for (const entry of ocr.lab_entries) {
      if (!entry.lab_type || entry.value == null || isNaN(entry.value)) continue;

      const { report, trend, alert_level, previous_values } = await storeLabEntry(
        user_id,
        entry.lab_type,
        entry.value,
        entry.unit,
        entry.reference_range,
        lab_date,
        ocr.raw_text
      );

      storedEntries.push(report);

      const ref = LabReferenceRanges[entry.lab_type.toLowerCase()];
      analyses.push({
        lab_type: entry.lab_type,
        value: entry.value,
        unit: entry.unit || ref?.unit,
        trend,
        alert_level,
        confidence: entry.confidence,
      });

      const suggestion = await suggestThresholdAdjustment(user_id, entry.lab_type, alert_level);
      if (suggestion) threshold_suggestions.push(suggestion);
    }

    if (storedEntries.length === 0) {
      res.status(422).json({
        ocr_status: "failed",
        message: "No valid lab values could be extracted from this image. Please use manual entry.",
        lab_entries: [],
      });
      return;
    }

    validateAndRespond(
      req,
      res,
      LabUploadResponseSchema,
      {
        ocr_status: ocr.ocr_status,
        lab_date,
        reports: storedEntries,
        analyses,
        threshold_suggestions,
        message: ocr.ocr_status === "low_confidence"
          ? "Lab values extracted but confidence is low. Please verify the values below."
          : "Lab values extracted and stored successfully.",
      },
      201
    );
    return;
  }

  const parse = ManualLabEntrySchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: "Invalid request", details: parse.error.issues });
    return;
  }

  const data = parse.data;
  const { report, trend, alert_level, previous_values } = await storeLabEntry(
    user_id,
    data.lab_type,
    Number(data.value),
    data.unit,
    data.reference_range,
    data.lab_date
  );

  const suggestion = await suggestThresholdAdjustment(user_id, data.lab_type, alert_level);

  validateAndRespond(
    req,
    res,
    LabUploadResponseSchema,
    {
      ocr_status: "manual",
      message: "Lab result recorded",
      report,
      analysis: {
        lab_type: data.lab_type,
        current_value: Number(data.value),
        unit: data.unit,
        trend,
        alert_level,
        previous_values,
      },
      threshold_suggestion: suggestion,
    },
    201
  );
});

router.get("/labs/trends", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const { lab_type } = req.query;

  let labs;
  if (lab_type && typeof lab_type === "string") {
    labs = await db
      .select()
      .from(labReportsTable)
      .where(and(eq(labReportsTable.user_id, user_id), eq(labReportsTable.lab_type, lab_type.toLowerCase())))
      .orderBy(desc(labReportsTable.lab_date), desc(labReportsTable.upload_date), desc(labReportsTable.lab_report_id));
  } else {
    labs = await db
      .select()
      .from(labReportsTable)
      .where(eq(labReportsTable.user_id, user_id))
      .orderBy(desc(labReportsTable.lab_date), desc(labReportsTable.upload_date), desc(labReportsTable.lab_report_id));
  }

  const groupedByType: Record<string, typeof labs> = {};
  for (const lab of labs) {
    if (!groupedByType[lab.lab_type]) groupedByType[lab.lab_type] = [];
    groupedByType[lab.lab_type].push(lab);
  }

  const trends = Object.entries(groupedByType).map(([type, entries]) => {
    const chronological = [...entries].reverse();
    const values = chronological.map((e) => e.value);
    const trend = computeTrend(values);
    const latest = entries[0];
    const ref = LabReferenceRanges[type.toLowerCase()];
    return {
      lab_type: type,
      current_value: latest.value,
      unit: latest.unit,
      reference_range: latest.reference_range,
      trend,
      alert_level: computeAlertLevel(type, latest.value),
      data_points: chronological.map((e) => ({ date: e.lab_date, value: e.value, lab_report_id: e.lab_report_id })),
      ref_min: ref?.min,
      ref_max: ref?.max,
    };
  });

  validateAndRespond(req, res, GetLabTrendsResponseSchema, { trends, count: trends.length });
});

router.get("/labs/interpretation", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const { lab_type } = req.query;

  if (!lab_type || typeof lab_type !== "string") {
    res.status(400).json({ error: "lab_type query param required" });
    return;
  }

  const entries = await db
    .select()
    .from(labReportsTable)
    .where(and(eq(labReportsTable.user_id, user_id), eq(labReportsTable.lab_type, lab_type.toLowerCase())))
    .orderBy(desc(labReportsTable.lab_date), desc(labReportsTable.upload_date), desc(labReportsTable.lab_report_id))
    .limit(5);

  if (entries.length === 0) {
    res.json({ interpretation: `No ${lab_type} results found yet.` });
    return;
  }

  const latest = entries[0];
  const chronological = [...entries].reverse();
  const values = chronological.map((e) => e.value);
  const trend = computeTrend(values);
  const alert_level = computeAlertLevel(lab_type, latest.value);
  const ref = LabReferenceRanges[lab_type.toLowerCase()];
  const refStr = latest.reference_range || (ref ? `${ref.min}–${ref.max} ${ref.unit}` : "");
  const previousValues = values.slice(0, -1);

  const interpretation = await interpretLabTrend(
    lab_type,
    latest.value,
    latest.unit || ref?.unit || "",
    refStr,
    trend,
    alert_level,
    previousValues
  );

  res.json({ interpretation, trend, alert_level });
});

router.delete("/labs/:lab_report_id", requireAuth, async (req, res) => {
  const user_id = req.user!.user_id;
  const lab_report_id = String(req.params.lab_report_id);

  const [existing] = await db
    .select()
    .from(labReportsTable)
    .where(eq(labReportsTable.lab_report_id, lab_report_id))
    .limit(1);

  if (!existing || existing.user_id !== user_id) {
    res.status(404).json({ error: "Lab report not found" });
    return;
  }

  await db.delete(labReportsTable).where(eq(labReportsTable.lab_report_id, lab_report_id));
  res.json({ message: "Lab report deleted" });
});

export default router;
