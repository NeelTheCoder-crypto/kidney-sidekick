import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/db", () => ({
  db: {
    insert: vi.fn(() => ({
      values: vi.fn(() => ({ catch: vi.fn() })),
    })),
  },
  auditLogsTable: {},
  foodExclusionsTable: {},
}));

import { makerCheckerFoodCheck } from "../../lib/makerChecker.js";

describe("makerCheckerFoodCheck rating consistency", () => {
  const ricePortion = {
    calories: 130,
    protein_g: 2.7,
    potassium_mg: 26,
    sodium_mg: 0,
    phosphorus_mg: 43,
  };

  it("repeats the same personalized rating for identical serving, limits, and daily totals", async () => {
    const thresholds = { phosphorus_mg_max: 200 };
    const todayTotals = { total_phosphorus_mg: 140 };

    const first = await makerCheckerFoodCheck(
      "user-1", "Green", ricePortion, thresholds, todayTotals, false
    );
    const repeated = await makerCheckerFoodCheck(
      "user-1", "Green", ricePortion, thresholds, todayTotals, false
    );

    expect(first.rating).toBe("Yellow");
    expect(first).toEqual(repeated);
    expect(first.warnings).toContain(
      "This will bring your daily phosphorus to 92% of your limit"
    );
  });

  it("keeps profile/portion limits distinct from today's remaining budget", async () => {
    const thresholds = { phosphorus_mg_max: 200 };
    const noPriorIntake = await makerCheckerFoodCheck(
      "user-1", "Green", ricePortion, thresholds, {}, false
    );
    const withPriorIntake = await makerCheckerFoodCheck(
      "user-1", "Green", ricePortion, thresholds,
      { total_phosphorus_mg: 140 }, false
    );

    expect(noPriorIntake.rating).toBe("Green");
    expect(noPriorIntake.warnings).toEqual([]);
    expect(withPriorIntake.rating).toBe("Yellow");
    expect(withPriorIntake.warnings).toContain(
      "This will bring your daily phosphorus to 92% of your limit"
    );
  });

  it("still applies individualized CKD limits to white rice portions", async () => {
    const result = await makerCheckerFoodCheck(
      "user-1",
      "Green",
      ricePortion,
      { phosphorus_mg_max: 80 },
      {},
      false
    );

    expect(result.rating).toBe("Red");
    expect(result.warnings).toContain(
      "This portion alone uses 54% of your daily phosphorus limit for a snack-sized food. Consider a smaller portion with your care team's guidance."
    );
  });
});