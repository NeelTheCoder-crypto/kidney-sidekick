/**
 * Unit tests for serving-label display logic.
 *
 * Covers the scenarios identified during the re-check feature:
 *   A) API returns its own label  → use API label (prefill is ignored)
 *   B) API returns null            → fall back to prefill label
 *   C) Neither label present       → show nothing (null)
 *   D) Rapid A→B re-check race    → each result carries its own label; no bleed-through
 */

import assert from "node:assert/strict";
import { resolveDisplayServingLabel } from "../servingLabel.js";

// A: API result has its own serving label — prefill must not override it
assert.equal(
  resolveDisplayServingLabel("100g", "1 cup"),
  "100g",
  "A: API label should take precedence over prefill label"
);

// B: API returns null/undefined — prefill label is the fallback
assert.equal(
  resolveDisplayServingLabel(null, "1 cup"),
  "1 cup",
  "B: prefill label shown when API returns null"
);
assert.equal(
  resolveDisplayServingLabel(undefined, "1 cup"),
  "1 cup",
  "B: prefill label shown when API returns undefined"
);

// C: No label from either source — result should be null (nothing rendered)
assert.equal(
  resolveDisplayServingLabel(null, null),
  null,
  "C: null when neither source provides a label"
);
assert.equal(
  resolveDisplayServingLabel(undefined, undefined),
  null,
  "C: null when both sources are undefined"
);

// D: Rapid A→B re-check ordering — each call independently resolves its own label
//    Simulates: re-check "Chicken" (prefill "1 cup"), then immediately check "Apple" (no prefill).
//    The second result must NOT carry the first call's prefill label.
const chickenResult = resolveDisplayServingLabel(null, "1 cup");   // prefill check
const appleResult   = resolveDisplayServingLabel(null, null);       // manual check, no prefill

assert.equal(chickenResult, "1 cup", "D: first re-check shows its prefill label");
assert.equal(appleResult,   null,    "D: subsequent manual check has no label (no bleed-through)");

console.log("All serving-label display tests passed ✓");
