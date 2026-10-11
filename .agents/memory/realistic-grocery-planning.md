---
name: Realistic grocery planning
description: One-person weekly budget, package purchases, shared ingredients, and the user's prohibition on named features
---
The user says meals are for one person and weekly groceries should not cost more than $65. Count the packages someone must buy, not merely the fractions consumed. A purchased bag of rice should be a main ingredient in several meals that week.

Encourage affordable canned ingredients when healthy and suitable for the person's restrictions. Food reuse should reflect ordinary household planning without sacrificing medical constraints.

Do not give these behaviors feature names or add promotional sections for them.

**Why:** The user emphasized that actual families buy whole bags and cans and reuse them; this practical behavior is expected, not something to promote as a named feature.

**How to apply:** Apply the budget and reuse across the entire week and meal replacements. Distinguish grocery estimates from actual retailer prices and do not assume people already own oil or seasonings.

Build the week's grocery basket cumulatively, including meals accepted earlier the same day. Accepting several meal suggestions against the same prior basket lets each pass individually while their combined purchases exceed the limit.

**Why:** A real weekly-generation check exposed this conflict although mocked integration tests passed.

**How to apply:** Any parallel generation must reserve and reconcile shared package costs before accepting recipes; otherwise accept slots sequentially against the updated basket.

Per-recipe affordability checks do not guarantee that a complete week can be generated. Reserve the week's required quantities and purchases rather than spending most of the budget on early menu choices.

**Why:** Live generation exhausted the weekly budget even though each previously accepted recipe passed the cumulative check. Mocked meals with a small shared pantry did not expose this.

**How to apply:** Verify a complete real generated week before declaring planning complete, and preserve existing saved meals when the complete replacement fails.

Use a mix of different recipes and a few repeats, rather than requiring every slot to be unique.

**Why:** When asked about repetition, the user selected “Keep every meal different” but clarified “Mix of both” in the additional comment.

**How to apply:** Preserve variety while allowing repeat portions; count both servings against the grocery purchases when the original recipe is accepted.

Remove exhausted groceries from subsequent recipe prompts, not just from the final acceptance check.

**Why:** Real generation repeatedly requested vegetables and lemons beyond the reserved quantities despite feedback listing remaining amounts. A broad ingredient catalog also conflicted with the narrower reserved basket.

**How to apply:** Keep the prompt's allowed foods aligned with actual remaining groceries and disallow overdrawn foods on a retry instead of repeatedly asking the model to shrink the same recipe.

Whole-week generation must fit the preview request deadline.

**Why:** A real request was aborted after 120 seconds and returned HTML instead of API JSON; mocked recipe generation did not expose the timeout.

**How to apply:** Generate independent drafts in bounded batches, reconcile shared quantities before acceptance, and verify a real full week through the preview API rather than only a direct server request.

Allocate grocery quantities across the week's servings before independent drafts are generated; free-form ingredient descriptions and measurements must not control purchase accounting.

**Why:** Live requests failed despite valid recipe JSON because ingredient names or units could not be priced. Merely constraining names still allowed zero quantities, causing more retries.

**How to apply:** Constrain both grocery identity and positive purchase-weight quantities, include repeated servings in the allocations, and preserve a final cumulative package-cost check. Cooking instructions do not change dry/raw/drained purchase weights.

The user says: "do not give the ingredients in grams but in measurements that are easy to measure."

**Why:** The user asked for practical kitchen measurements rather than the generator's internal weights.

**How to apply:** Display household measures without replacing the underlying quantities used for nutrition and package budgeting. Use ingredient-specific equivalents, distinguish dry from cooked, and identify approximate conversions.
