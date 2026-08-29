---
name: USDA match quality
description: Preventing plausible-looking but incorrect USDA FoodData Central search matches.
---

USDA search results must not be accepted based on token overlap alone. Favor descriptions that begin with the normalized requested food, compare generic and broad search datasets, and penalize unrequested transformed forms such as dried, juice, pie, canned, sauce, jam, or jelly.

**Why:** A live lookup for a plain apple returned an apple croissant and then a dried apple record; both contained the word “apple” and had complete nutrient records, but produced dangerously incorrect values for a standard fresh apple.

**How to apply:** When changing USDA ranking, test representative plain foods against the live service as well as mocks. Keep strict direct-match requirements separate from looser ingredient matching, and route uncertain whole foods through ingredient resolution or the explicit unavailable state.