import { z } from "zod";
import type { Request, Response } from "express";
import {
  FoodCheckResponse,
  RestaurantCheckResponse,
  GetDailyLogsResponse,
  CreateDailyLogResponseSchema,
} from "@workspace/api-zod";

export { FoodCheckResponse as FoodCheckResponseSchema };
export { RestaurantCheckResponse as RestaurantCheckResponseSchema };
export { GetDailyLogsResponse as GetDailyLogsResponseSchema };
export { CreateDailyLogResponseSchema };

export function validateAndRespond(
  req: Request,
  res: Response,
  schema: z.ZodTypeAny,
  payload: unknown,
  status = 200
): void {
  const result = schema.safeParse(payload);
  if (!result.success) {
    req.log.error(
      { zodErrors: result.error.issues },
      "Response shape drift: server payload does not match OpenAPI schema"
    );
    if (process.env.NODE_ENV !== "production") {
      res.status(500).json({
        error: "Internal server error: response schema mismatch",
        details: result.error.issues,
      });
      return;
    }
  }
  res.status(status).json(payload);
}
