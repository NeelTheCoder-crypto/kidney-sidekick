/**
 * Manually maintained schemas for POST /preferences/exclusions (201)
 * and POST /preferences/comorbidities (201).
 * Orval only generates Zod schemas for 200 responses; 201 responses need manual schemas.
 * Keep in sync with PostExclusionResponse and PostComorbidityResponse in openapi.yaml.
 */
import * as zod from "zod";

const FoodExclusionSchema = zod.object({
  exclusion_id: zod.string().uuid(),
  user_id: zod.string().uuid(),
  food_item: zod.string(),
  reason: zod.string().nullish(),
  created_at: zod.coerce.date(),
  updated_at: zod.coerce.date(),
});

export const PostExclusionResponseSchema = zod.object({
  message: zod.string(),
  exclusion: FoodExclusionSchema,
});

const ComorbiditySchema = zod.object({
  comorbidity_id: zod.string().uuid(),
  user_id: zod.string().uuid(),
  comorbidity_name: zod.string(),
  severity: zod.enum(["mild", "moderate", "severe"]).nullish(),
  created_at: zod.coerce.date(),
  updated_at: zod.coerce.date(),
});

export const PostComorbidityResponseSchema = zod.object({
  message: zod.string(),
  comorbidity: ComorbiditySchema,
});
