/**
 * Manually maintained schema for POST /labs/upload (201).
 * Orval only generates Zod schemas for 200 responses; 201 responses need manual schemas.
 * This schema covers both the OCR image path and the manual entry path.
 * Keep in sync with the LabUploadResponse schema in openapi.yaml.
 */
import * as zod from "zod";

const LabTrendAnalysisSchema = zod.object({
  previous_values: zod.array(zod.number()).optional(),
  trend: zod.enum(["increasing", "decreasing", "stable"]).optional(),
  alert_level: zod.enum(["normal", "warning", "critical"]).optional(),
});

const LabReportSchema = zod.object({
  lab_report_id: zod.string().uuid(),
  user_id: zod.string().uuid(),
  upload_date: zod.coerce.date(),
  lab_date: zod.string(),
  lab_type: zod.string(),
  value: zod.number(),
  unit: zod.string().nullish(),
  reference_range: zod.string().nullish(),
  trend_analysis: LabTrendAnalysisSchema.nullish(),
  ocr_text: zod.string().nullish(),
  created_at: zod.coerce.date(),
  updated_at: zod.coerce.date(),
});

const LabAnalysisSchema = zod.object({
  lab_type: zod.string(),
  value: zod.number(),
  unit: zod.string().nullish(),
  trend: zod.enum(["increasing", "decreasing", "stable"]),
  alert_level: zod.enum(["normal", "warning", "critical"]),
  confidence: zod.number().nullish(),
});

const LabManualAnalysisSchema = zod.object({
  lab_type: zod.string(),
  current_value: zod.number(),
  unit: zod.string().nullish(),
  trend: zod.enum(["increasing", "decreasing", "stable"]),
  alert_level: zod.enum(["normal", "warning", "critical"]),
  previous_values: zod.array(zod.number()),
});

const ThresholdSuggestionSchema = zod.object({
  nutrient: zod.string(),
  current_max: zod.number().nullable(),
  suggested_max: zod.number(),
  reason: zod.string(),
});

export const LabUploadResponseSchema = zod.object({
  ocr_status: zod.string(),
  message: zod.string(),
  lab_date: zod.string().nullish(),
  reports: zod.array(LabReportSchema).nullish(),
  analyses: zod.array(LabAnalysisSchema).nullish(),
  threshold_suggestions: zod.array(ThresholdSuggestionSchema).nullish(),
  report: LabReportSchema.nullish(),
  analysis: LabManualAnalysisSchema.nullish(),
  threshold_suggestion: ThresholdSuggestionSchema.nullish(),
});
