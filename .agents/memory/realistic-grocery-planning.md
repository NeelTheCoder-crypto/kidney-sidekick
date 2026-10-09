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
