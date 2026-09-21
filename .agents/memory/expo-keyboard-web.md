---
name: Expo keyboard handling
description: Web compatibility constraint for keyboard-aware containers in the Expo artifact
---

Use the project’s web-safe keyboard-aware scroll wrapper for full-page forms and scrollable modal forms instead of rendering keyboard-controller avoidance components directly on web.

**Why:** Direct keyboard-controller avoidance rendered a blank Expo web preview with an empty runtime error, while the compatibility wrapper preserved native keyboard awareness and fell back safely on web.

**How to apply:** For screens or modal sheets with text fields, prefer the compatibility wrapper around the scrollable content. Keep the root keyboard provider for native behavior.