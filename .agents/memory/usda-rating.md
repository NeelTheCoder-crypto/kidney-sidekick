---
name: computeBaseRating signature
description: computeBaseRating in lib/usda.ts only accepts sodium_mg, potassium_mg, phosphorus_mg — no other fields.
---

`computeBaseRating` signature (artifacts/api-server/src/lib/usda.ts):
```ts
function computeBaseRating(
  nutrients: { sodium_mg: number; potassium_mg: number; phosphorus_mg: number }
): "Green" | "Yellow" | "Red"
```

**Why:** Only these three nutrients are used for the CKD traffic-light thresholds in the USDA flow. Passing extra fields (calories, protein_g, fluid_ml) causes TS2353 type error.

**How to apply:** When calling computeBaseRating from the restaurant-check route or any other handler, extract only the three required fields.
