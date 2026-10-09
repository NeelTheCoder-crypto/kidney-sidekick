---
name: Food checking expectations
description: User requirements for excluded foods, approximate menu descriptions, and checked nutrition in the log
---
People must be able to check a food even when they cannot eat it. Personal exclusions should create a visible warning, not stop the nutrition lookup.

Restaurant descriptions need not match the official name exactly. Infer the actual menu item from that restaurant's menu; don't hide materially ambiguous matches.

The nutrition shown by either checker is what should be logged. Do not silently look the same item up again using a different nutrition source.

**Why:** The user explicitly requested these behaviors so checking remains informative and the food log reflects the result they saw.

**How to apply:** Preserve these expectations when changing checking, matching, portions, or logging. Nutrition availability and exclusion suitability are separate concerns.
